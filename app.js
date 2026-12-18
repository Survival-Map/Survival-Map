let initializeApp, getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut, updateProfile;
let getFirestore, doc, setDoc, getDoc, getDocs, addDoc, collection, query, where, onSnapshot, serverTimestamp, updateDoc, deleteDoc, limit;

window.addEventListener('error', e => {
  const panel = $('authMsg');
  if (panel && !user) panel.textContent = 'App error: ' + (e.message || 'Unknown JavaScript error');
});
window.addEventListener('unhandledrejection', e => {
  const panel = $('authMsg');
  if (panel && !user) panel.textContent = 'Startup error: ' + (e.reason?.message || String(e.reason || 'Unknown error'));
});

/* 1) Replace this object with your Firebase web app config. Never put service-account keys here. */
const firebaseConfig = {
  apiKey: "AIzaSyBvROuTAv7JJxKTuj_p293oHwusZpn13Gw",
  authDomain: "survival-map-ae30a.firebaseapp.com",
  projectId: "survival-map-ae30a",
  storageBucket: "survival-map-ae30a.firebasestorage.app",
  messagingSenderId: "656267787286",
  appId: "1:656267787286:web:16c2a1db995ced172a8937",
  measurementId: "G-2YYHFYF5NN"
};
const configReady = !Object.values(firebaseConfig).some(v => String(v).startsWith("YOUR_"));
const $ = id => document.getElementById(id);
let auth, db, user=null, map, meMarker=null, trailLayer=null, gpsWatch=null, heading=null, last=null;
let unsubscribers=[], friendDocs=[], publicDocs=[], blockedIds=new Set(), trail=[], trailPaused=false, friendLocationUnsubs={};
const localTrailKey=()=>`sm-trail-${user?.uid||'guest'}`;
function toast(s){$('toast').textContent=s;$('toast').style.display='block';setTimeout(()=>$('toast').style.display='none',2600)}
function msg(id,s){$(id).textContent=s}
function clean(s){return String(s||'').trim()}
function safeText(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function stopListeners(){unsubscribers.forEach(fn=>fn());unsubscribers=[];Object.values(friendLocationUnsubs).forEach(fn=>fn());friendLocationUnsubs={};}
function initMap(){
 if(map)return;
 map=L.map('map').setView([20.5937,78.9629],5);
 const streets=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'});
 const satellite=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:18,attribution:'Tiles © Esri'});
 const labels=L.tileLayer('https://{s}.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}{r}.png',{maxZoom:19,attribution:'© CARTO'});
 let layer='both';satellite.addTo(map);labels.addTo(map);
 $('mapLayer')?.addEventListener('change',e=>{[streets,satellite,labels].forEach(x=>map.removeLayer(x));layer=e.target.value;if(layer==='street')streets.addTo(map);else{satellite.addTo(map);if(layer==='both')labels.addTo(map)}});
 trailLayer=L.polyline([],{color:'#9cdbb1',weight:4}).addTo(map);
 try{trail=JSON.parse(localStorage.getItem(localTrailKey())||'[]')}catch{trail=[]}
 trailLayer.setLatLngs(trail.map(p=>[p.lat,p.lon]));
}
function personIcon(label,kind='friend',bearing=null){
 const arrow=bearing===null?'':`<span class="direction-arrow" style="transform:translateX(-50%) rotate(${bearing}deg)">➤</span>`;
 return L.divIcon({className:'person-div-icon',html:`<div class="map-person ${kind}">${arrow}<span class="marker-label">${safeText(label)}</span><span class="marker-dot"></span></div>`,iconSize:[1,1],iconAnchor:[0,0]});
}
function drawPeople(){
 if(!map)return;
 if(window.peopleMarkers)window.peopleMarkers.forEach(m=>map.removeLayer(m));
 window.peopleMarkers=[];
 friendDocs.forEach(f=>{
   if(!f.location||blockedIds.has(f.uid)||!Number.isFinite(f.location.lat)||!Number.isFinite(f.location.lon))return;
   const name=f.displayName||f.username||'Friend';
   const m=L.marker([f.location.lat,f.location.lon],{icon:personIcon(name,'friend',Number.isFinite(f.location.heading)?f.location.heading:null)}).addTo(map)
     .bindPopup(`<b>${safeText(name)}</b><br>Accepted friend · Precise location`);
   window.peopleMarkers.push(m);
 });
 publicDocs.forEach(p=>{
   if(blockedIds.has(p.uid)||friendDocs.some(f=>f.uid===p.uid))return;
   // Public records intentionally store coarse grid-cell indexes, not raw GPS coordinates.
   const lat=Number.isFinite(p.lat)?p.lat:(Number.isFinite(p.latCell)?p.latCell/100-90+0.005:NaN);
   const lon=Number.isFinite(p.lon)?p.lon:(Number.isFinite(p.lonCell)?p.lonCell/100-180+0.005:NaN);
   if(!Number.isFinite(lat)||!Number.isFinite(lon))return;
   const name=p.displayName||p.username||'Public user';
   const m=L.marker([lat,lon],{icon:personIcon(name,'public')}).addTo(map)
     .bindPopup(`<b>${safeText(name)}</b><br>Approximate public area (not exact)`);
   window.peopleMarkers.push(m);
 });
}
function haversine(a,b){const R=6371,dLat=(b.lat-a.lat)*Math.PI/180,dLon=(b.lon-a.lon)*Math.PI/180,x=Math.sin(dLat/2)**2+Math.cos(a.lat*Math.PI/180)*Math.cos(b.lat*Math.PI/180)*Math.sin(dLon/2)**2;return 2*R*Math.asin(Math.sqrt(x))}
function renderTrail(){if(trailLayer)trailLayer.setLatLngs(trail.map(p=>[p.lat,p.lon]));let km=0;for(let i=1;i<trail.length;i++)km+=haversine(trail[i-1],trail[i]);$('distance').textContent=km.toFixed(2)}
async function startGPS(){
 if(!navigator.geolocation){toast('GPS is not supported in this browser');return}
 if(gpsWatch!==null)return;
 gpsWatch=navigator.geolocation.watchPosition(async pos=>{
   const c=pos.coords,p={lat:c.latitude,lon:c.longitude,t:Date.now()};
   last=p;
   heading=Number.isFinite(c.heading)&&c.heading>=0?c.heading:null;
   $('heading').textContent=heading===null?'--':Math.round(heading);
   if(!meMarker)meMarker=L.marker([p.lat,p.lon],{icon:personIcon('YOU','you',heading)}).addTo(map).bindPopup('<b>You</b><br>Your device location (visible only on this device unless sharing is enabled)');
   else {meMarker.setLatLng([p.lat,p.lon]);meMarker.setIcon(personIcon('YOU','you',heading));}
   if(!window.hasCenteredOnFirstFix){map.setView([p.lat,p.lon],16);window.hasCenteredOnFirstFix=true;}
   $('speed').textContent=Number.isFinite(c.speed)?(c.speed*3.6).toFixed(1):'--';
   $('altitude').textContent=Number.isFinite(c.altitude)?Math.round(c.altitude):'--';
   if(!trailPaused){const prev=trail[trail.length-1];if(!prev||Date.now()-prev.t>3000){trail.push(p);if(trail.length>2500)trail=trail.slice(-2500);localStorage.setItem(localTrailKey(),JSON.stringify(trail));renderTrail()}}
   if(user)await publishLocation(p,c.accuracy);
 },err=>toast(`GPS error: ${err.message}`),{enableHighAccuracy:true,maximumAge:1500,timeout:20000});
}
function publicGridCell(p){
 // Store only 0.01-degree cell indexes (roughly 1.1 km north-south); never store public raw coordinates.
 return {latCell:Math.floor((p.lat+90)*100),lonCell:Math.floor((p.lon+180)*100)};
}
async function publishLocation(p,accuracy){
 const pref=await getDoc(doc(db,'users',user.uid));const visibility=pref.exists()?pref.data().visibility:'off';
 const mode=pref.data()?.sharingActive===true?visibility:'off';
 if(mode==='friends'||mode==='both'){
   await setDoc(doc(db,'users',user.uid,'private','location'),{lat:p.lat,lon:p.lon,accuracy:Math.round(accuracy||0),updatedAt:serverTimestamp()});
 }else{await deleteDoc(doc(db,'users',user.uid,'private','location')).catch(()=>{});}
 if(mode==='public'||mode==='both'){
   const rough=publicGridCell(p);
   await setDoc(doc(db,'publicLocations',user.uid),{uid:user.uid,...rough,username:pref.data()?.username||'',displayName:pref.data()?.displayName||'',updatedAt:serverTimestamp(),expiresAt:Date.now()+10*60*1000});
 }else{await deleteDoc(doc(db,'publicLocations',user.uid)).catch(()=>{});}
 $('sharingBadge').textContent=mode==='off'?'SHARING OFF':`SHARING: ${mode.toUpperCase()}`;
}
async function loadPrivacy(){
 const s=await getDoc(doc(db,'users',user.uid));const d=s.data()||{};
 $('visibility').value=d.visibility||'off';$('sharingBadge').textContent=d.sharingActive?`SHARING: ${(d.visibility||'off').toUpperCase()}`:'SHARING OFF';
 msg('privacyMsg',d.sharingActive?'Location sharing is ON.':'Location sharing is OFF.');
}
async function setSharing(active){
 const visibility=$('visibility').value;
 await setDoc(doc(db,'users',user.uid),{visibility,sharingActive:active},{merge:true});
 if(!active){await deleteDoc(doc(db,'users',user.uid,'private','location')).catch(()=>{});await deleteDoc(doc(db,'publicLocations',user.uid)).catch(()=>{});$('sharingBadge').textContent='SHARING OFF';msg('privacyMsg','Sharing stopped. Your live location was removed.');}
 else {if(!last)await startGPS();if(last)await publishLocation(last,0);msg('privacyMsg',`Sharing enabled: ${visibility}. Public viewers only receive an approximate area.`);toast('Location sharing enabled');}
}
async function refreshBlocked(){
 const snap=await getDocs(collection(db,'users',user.uid,'blocks'));blockedIds=new Set(snap.docs.map(d=>d.id));
 $('blocked').innerHTML=snap.empty?'<p class="muted">No blocked users.</p>':snap.docs.map(d=>`<div class="person"><div class="meta"><b>${safeText(d.data().label||d.id)}</b></div><button data-unblock="${d.id}">Unblock</button></div>`).join('');
 $('blocked').querySelectorAll('[data-unblock]').forEach(b=>b.onclick=()=>unblock(b.dataset.unblock));
}
async function refreshFriends(){
 const q=query(collection(db,'friendships'),where('members','array-contains',user.uid),where('status','==','accepted'));
 const snap=await getDocs(q);const rows=[];
 for(const d of snap.docs){const data=d.data(),other=data.members.find(x=>x!==user.uid);if(!other||blockedIds.has(other))continue;const profile=await getDoc(doc(db,'publicProfiles',other));let location=null;
   try{const loc=await getDoc(doc(db,'users',other,'private','location'));if(loc.exists())location=loc.data()}catch{}
   rows.push({uid:other,...(profile.data()||{}),location});
 }
 friendDocs=rows;
 for(const f of rows){
   if(!friendLocationUnsubs[f.uid]){
     friendLocationUnsubs[f.uid]=onSnapshot(doc(db,'users',f.uid,'private','location'),snap=>{
       const current=friendDocs.find(x=>x.uid===f.uid);
       if(current){current.location=snap.exists()?snap.data():null;drawPeople();const label=document.querySelector(`[data-friend-location="${f.uid}"]`);if(label)label.textContent=current.location?'Sharing precise location':'Not sharing location';}
     },()=>{const current=friendDocs.find(x=>x.uid===f.uid);if(current)current.location=null;drawPeople();});
   }
 }
 for(const uid of Object.keys(friendLocationUnsubs)){if(!rows.some(f=>f.uid===uid)){friendLocationUnsubs[uid]();delete friendLocationUnsubs[uid];}}
 drawPeople();
 $('friends').innerHTML=rows.length?rows.map(f=>`<div class="person"><div class="meta"><b>${safeText(f.displayName||f.username||'Friend')}</b><small data-friend-location="${f.uid}">${f.location?'Sharing precise location':'Not sharing location'}</small></div><div class="actions"><button data-block="${f.uid}">Block</button><button data-report="${f.uid}">Report</button></div></div>`).join(''):'<p class="muted">No accepted friends yet.</p>';
 bindPersonActions();
}
async function refreshPublic(){
 const profiles=await getDocs(query(collection(db,'publicProfiles'),limit(100)));
 const locations=await Promise.all(profiles.docs.filter(d=>d.id!==user.uid&&!blockedIds.has(d.id)).map(async d=>{
   try{const loc=await getDoc(doc(db,'publicLocations',d.id));return loc.exists()?{...loc.data(),uid:d.id,...(d.data())}:null}catch{return null}
 }));
 publicDocs=locations.filter(p=>p&&p.expiresAt>Date.now());
 drawPeople();
 $('publicPeople').innerHTML=publicDocs.length?publicDocs.map(p=>`<div class="person"><div class="meta"><b>${safeText(p.displayName||p.username||'Public user')}</b><small>Approximate area only</small></div><div class="actions"><button data-block="${p.uid}">Block</button><button data-report="${p.uid}">Report</button></div></div>`).join(''):'<p class="muted">No public opt-in users currently visible.</p>';
 bindPersonActions();
}
function bindPersonActions(){
 document.querySelectorAll('[data-block]').forEach(b=>b.onclick=()=>blockUser(b.dataset.block));
 document.querySelectorAll('[data-report]').forEach(b=>b.onclick=()=>reportUser(b.dataset.report));
}
async function blockUser(uid){
 if(uid===user.uid)return;const profile=await getDoc(doc(db,'publicProfiles',uid));
 await setDoc(doc(db,'users',user.uid,'blocks',uid),{label:profile.data()?.username||'Blocked user',createdAt:serverTimestamp()});
 await refreshBlocked();await refreshFriends();await refreshPublic();toast('User blocked. Their location is hidden from you.');
}
async function unblock(uid){await deleteDoc(doc(db,'users',user.uid,'blocks',uid));await refreshBlocked();await refreshFriends();await refreshPublic();toast('User unblocked');}
async function reportUser(uid){
 const reason=prompt('Briefly describe why you are reporting this user (no emergency reports):');if(!reason)return;
 await addDoc(collection(db,'reports'),{reporterUid:user.uid,reportedUid:uid,reason:reason.slice(0,500),createdAt:serverTimestamp(),status:'new'});
 toast('Report submitted for review');
}
async function loadRequests(){
 const snap=await getDocs(collection(db,'friendRequests',user.uid,'incoming'));
 $('requests').innerHTML=snap.empty?'<p class="muted">No incoming requests.</p>':snap.docs.map(d=>`<div class="person"><div class="meta"><b>${safeText(d.data().fromUsername||'User')}</b><small>Wants to connect</small></div><div class="actions"><button data-accept="${d.id}" class="primary">Accept</button><button data-reject="${d.id}">Decline</button></div></div>`).join('');
 $('requests').querySelectorAll('[data-accept]').forEach(b=>b.onclick=()=>acceptRequest(b.dataset.accept));
 $('requests').querySelectorAll('[data-reject]').forEach(b=>b.onclick=()=>deleteDoc(doc(db,'friendRequests',user.uid,'incoming',b.dataset.reject)).then(loadRequests));
}
async function acceptRequest(fromUid){
 const req=await getDoc(doc(db,'friendRequests',user.uid,'incoming',fromUid));if(!req.exists())return;
 const pair=[user.uid,fromUid].sort();const id=pair.join('_');
 await setDoc(doc(db,'friendships',id),{members:pair,status:'accepted',createdAt:serverTimestamp()});
 await deleteDoc(doc(db,'friendRequests',user.uid,'incoming',fromUid));await loadRequests();await refreshFriends();toast('Friend added');
}
async function sendRequest(){
 const name=clean($('friendUsername').value).toLowerCase().replace(/^@/,'');if(!name)return;
 const q=query(collection(db,'publicProfiles'),where('username','==',name),limit(1));const s=await getDocs(q);
 if(s.empty){msg('friendMsg','Username not found. Check the exact username.');return}
 const target=s.docs[0].id;if(target===user.uid){msg('friendMsg','That is your own username.');return}
 if(blockedIds.has(target)){msg('friendMsg','Unblock this user before sending a request.');return}
 await setDoc(doc(db,'friendRequests',target,'incoming',user.uid),{fromUid:user.uid,fromUsername:(await getDoc(doc(db,'users',user.uid))).data()?.username||'',createdAt:serverTimestamp()});
 msg('friendMsg','Friend request sent.');
}
async function saveProfile(){
 const username=clean($('username').value).toLowerCase().replace(/[^a-z0-9_]/g,'').slice(0,20),displayName=clean($('displayName').value).slice(0,40);
 if(username.length<3){msg('profileMsg','Username must be at least 3 characters (letters, numbers, underscore).');return}
 const ref=doc(db,'publicProfiles',user.uid);
 const existing=await getDocs(query(collection(db,'publicProfiles'),where('username','==',username),limit(2)));
 if(existing.docs.some(d=>d.id!==user.uid)){msg('profileMsg','That username is already taken.');return}
 await setDoc(doc(db,'users',user.uid),{username,displayName},{merge:true});
 await setDoc(ref,{uid:user.uid,username,displayName},{merge:true});
 msg('profileMsg','Profile saved.');toast('Profile updated');
}
function initTabs(){document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.tabcontent').forEach(x=>x.hidden=x.id!==`tab-${b.dataset.tab}`)})}
function setupTrail(){
 $('pauseTrail').onclick=()=>{trailPaused=!trailPaused;$('pauseTrail').textContent=trailPaused?'Resume trail':'Pause trail'};
 $('clearTrail').onclick=()=>{if(confirm('Delete your locally saved trail?')){trail=[];localStorage.removeItem(localTrailKey());renderTrail();}};
 $('exportTrail').onclick=()=>{const pts=trail.map(p=>`<trkpt lat="${p.lat}" lon="${p.lon}"><time>${new Date(p.t).toISOString()}</time></trkpt>`).join('');const xml=`<?xml version="1.0"?><gpx version="1.1" creator="Survival Map"><trk><name>Survival Map trail</name><trkseg>${pts}</trkseg></trk></gpx>`;const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([xml],{type:'application/gpx+xml'}));a.download='survival-map-trail.gpx';a.click();URL.revokeObjectURL(a.href)};
 $('centerBtn').onclick=async()=>{if(last){map.setView([last.lat,last.lon],17);return;}toast('Getting your location…');await startGPS();};
}
function subscribePublic(){
 const unsub=onSnapshot(query(collection(db,'publicProfiles'),limit(100)),async snap=>{
   const ids=snap.docs.map(d=>d.id).filter(id=>id!==user.uid&&!blockedIds.has(id));
   const locations=await Promise.all(ids.map(async id=>{try{const d=await getDoc(doc(db,'publicLocations',id));if(!d.exists())return null;const prof=snap.docs.find(x=>x.id===id)?.data()||{};return {...d.data(),uid:id,...prof}}catch{return null}}));
   publicDocs=locations.filter(p=>p&&p.expiresAt>Date.now());drawPeople();
   $('publicPeople').innerHTML=publicDocs.length?publicDocs.map(p=>`<div class="person"><div class="meta"><b>${safeText(p.displayName||p.username||'Public user')}</b><small>Approximate area only</small></div><div class="actions"><button data-block="${p.uid}">Block</button><button data-report="${p.uid}">Report</button></div></div>`).join(''):'<p class="muted">No public opt-in users currently visible.</p>';bindPersonActions();
 });
 unsubscribers.push(unsub);
}
async function boot(u){
 user=u;stopListeners();$('authPanel').hidden=true;$('appPanel').hidden=false;$('authState').textContent='SIGNED IN';
 initMap();initTabs();setupTrail();renderTrail();await refreshBlocked();
 const profile=await getDoc(doc(db,'users',u.uid));$('username').value=profile.data()?.username||'';$('displayName').value=profile.data()?.displayName||u.displayName||'';
 await loadPrivacy();await loadRequests();await refreshFriends();await refreshPublic();subscribePublic();
 const friendUnsub=onSnapshot(query(collection(db,'friendships'),where('members','array-contains',u.uid),where('status','==','accepted')),()=>refreshFriends());unsubscribers.push(friendUnsub);
 const requestUnsub=onSnapshot(collection(db,'friendRequests',u.uid,'incoming'),()=>loadRequests());unsubscribers.push(requestUnsub);
}
function authError(e){msg('authMsg',e.message.replace('Firebase:','').trim())}
if(!configReady){$('authPanel').hidden=false;msg('authMsg','Setup required: add your Firebase web app config in app.js, then enable Email/Password and Google sign-in in Firebase Authentication.');}
else{
 (async()=>{
  try{
   const firebaseApp=await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js");
   const firebaseAuth=await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js");
   const firebaseStore=await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js");
   ({initializeApp}=firebaseApp);
   ({getAuth,createUserWithEmailAndPassword,signInWithEmailAndPassword,GoogleAuthProvider,signInWithPopup,onAuthStateChanged,signOut,updateProfile}=firebaseAuth);
   ({getFirestore,doc,setDoc,getDoc,getDocs,addDoc,collection,query,where,onSnapshot,serverTimestamp,updateDoc,deleteDoc,limit}=firebaseStore);
   const app=initializeApp(firebaseConfig);auth=getAuth(app);db=getFirestore(app);
   $('signup').onclick=async()=>{try{const c=await createUserWithEmailAndPassword(auth,clean($('email').value),$('password').value);await setDoc(doc(db,'users',c.user.uid),{visibility:'off',sharingActive:false,createdAt:serverTimestamp()});}catch(e){authError(e)}};
   $('login').onclick=async()=>{try{await signInWithEmailAndPassword(auth,clean($('email').value),$('password').value)}catch(e){authError(e)}};
   $('google').onclick=async()=>{try{await signInWithPopup(auth,new GoogleAuthProvider())}catch(e){authError(e)}};
   $('logout').onclick=async()=>{if(gpsWatch!==null)navigator.geolocation.clearWatch(gpsWatch);gpsWatch=null;await signOut(auth)};
   $('saveProfile').onclick=()=>saveProfile().catch(e=>msg('profileMsg',e.message));
   $('sendRequest').onclick=()=>sendRequest().catch(e=>msg('friendMsg',e.message));
   $('startSharing').onclick=()=>setSharing(true).catch(e=>toast(e.message));$('stopSharing').onclick=()=>setSharing(false).catch(e=>toast(e.message));
   $('visibility').onchange=()=>{if(user)setDoc(doc(db,'users',user.uid),{visibility:$('visibility').value},{merge:true}).catch(e=>msg('privacyMsg',e.message));};
   onAuthStateChanged(auth,u=>{if(u)boot(u).catch(e=>{msg('authMsg','App setup failed: '+e.message);$('appPanel').hidden=false;});else{stopListeners();$('appPanel').hidden=true;$('authPanel').hidden=false;$('authState').textContent='SIGNED OUT'}});
  }catch(e){
   console.error('Firebase startup failed:',e);
   $('authPanel').hidden=false;
   msg('authMsg','Could not connect to Firebase. Check your internet connection, then reload. Details: '+(e.message||e));
  }
 })();
}
