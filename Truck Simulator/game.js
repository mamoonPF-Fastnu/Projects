import * as THREE from '/node_modules/three/build/three.module.js';
import { GLTFLoader } from '/node_modules/three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js';

'use strict';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const canvas = $('#world');
const state = { screen: 'home', camera: 'third', time: 'day', weather: 'clear', map: 'redwood', quality: localStorage.getItem('longhaul-quality') || 'auto', mode: 'free', engine: false, onFoot: false, speed: 0, truckX: 3.2, truckZ: 0, playerX: 5.8, playerZ: .8, steer: 0, fuel: 94, condition: 100, money: 12450, deliveries: 0, earned: 0, rig: 'cascadia', owned: JSON.parse(localStorage.getItem('longhaul-owned-rigs') || '["cascadia"]'), paint: 'sage', lights: 'standard', cabin: 'sleeper', tyres: 'road', authMode: 'login', profile: null, token: localStorage.getItem('longhaul-token') || '', activeMission: null, distance: 0, sound: true, assist: 'realistic', collisionCooldown: 0, trialTime: 90 };
let renderer, scene, camera, worldRoot, truck, player, roadMesh, roadMaterial, groundMaterial, sunLight, hemiLight, textureLoader, modelLoader, pmremGenerator, currentSky, rainPoints, rainVelocities, vehicleModels = {}, loadingVehicleAssets = new Set(), traffic = [], mapGroups = {}, roadMarkers = [], trees = [], wheelMeshes = [], lampMeshes = [], engineAudio, lastFrame = performance.now(), toastTimer;
const paints = { sage: ['Evergreen', '#b6c4a6'], charcoal: ['Graphite', '#69736f'], amber: ['Harvest Gold', '#cf873e'], ivory: ['Alpine White', '#e4dfc9'] };
const options = {
  paint: [['sage','Evergreen','#b6c4a6'],['charcoal','Graphite','#69736f'],['amber','Harvest Gold','#cf873e'],['ivory','Alpine White','#e4dfc9']],
  lights: [['standard','Classic','◉'],['led','LED beam','◌'],['aux','Rally bar','▤']],
  cabin: [['sleeper','Sleeper','▰'],['day','Day cab','▱'],['lux','Long-haul luxe','◆']],
  tyres: [['road','Highway','◎'],['allterrain','All-terrain','◉'],['heavy','Heavy duty','●']]
};
const rigs = { cascadia: ['CASCADE LONG HAUL', 145000, '#b6c4a6'], western: ['SUMMIT BOX HAULER', 196000, '#cf873e'], kenworth: ['QUARRY TIPPER 8X4', 219000, '#d7ad3b'] };
const mapDetails = { redwood: { title:'Redwood Pass', area:'REDWOOD PASS', world:'PACIFIC NORTHWEST', image:'mountain.webp', fog:'#afc5c0', ground:'#485848', road:'#303536' }, desert: { title:'Sunset Basin', area:'SUNSET BASIN', world:'SOUTHWEST DESERT', image:'desert.webp', fog:'#d1ac82', ground:'#b47d4e', road:'#383433' }, city: { title:'Port Mason', area:'PORT MASON', world:'COASTAL METRO', image:'city.webp', fog:'#9eafb1', ground:'#46504b', road:'#292f32' } };
try { const saved=JSON.parse(localStorage.getItem('longhaul-config')||'{}'); for(const key of ['rig','paint','lights','cabin','tyres']) if(saved[key] && (key==='rig'?rigs:saved[key] && (key==='paint'?paints:options[key].map(item=>item[0]).reduce((acc,id)=>(acc[id]=true,acc),{})))[saved[key]]) state[key]=saved[key]; } catch (_) {}

function notify(message) { const el = $('#toast'); el.textContent = message; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600); }
function showScreen(name) {
  if (name === 'drive' && state.screen !== 'drive') { state.speed = 0; state.engine = false; state.onFoot = false; $('#engineState').textContent = 'ENGINE OFF'; }
  if (name !== 'drive' && state.screen === 'drive') { state.speed = 0; state.engine = false; $('#engineState').textContent = 'ENGINE OFF'; $('#startEngineBtn b').textContent = 'START ENGINE'; $('#startEngineBtn small').textContent = 'CLICK TO IGNITE'; }
  $$('.screen').forEach(s => s.classList.toggle('active', s.id === name));
  $$('.nav-link').forEach(b => b.classList.toggle('active', b.dataset.go === name));
  state.screen = name;
  if (name === 'leaderboard') loadLeaderboard();
  if (name === 'account') updateAccount();
  if (name === 'garage') renderOptions($('.custom-tab.active')?.dataset.tab || 'paint');
  $('#pausePanel').classList.remove('open');
  $('#mapPanel').classList.remove('open');
}
$$('[data-go]').forEach(button => button.addEventListener('click', () => showScreen(button.dataset.go)));

function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  return fetch(path, { ...options, headers }).then(async response => {
    let data = {}; try { data = await response.json(); } catch (_) {}
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
    return data;
  });
}
function updateAccount() {
  const signedIn = !!state.profile;
  $('#accountSignedOut').hidden = signedIn; $('#accountSignedIn').hidden = !signedIn;
  $('#profileLabel').textContent = signedIn ? state.profile.username.toUpperCase() : 'GUEST DRIVER';
  $('.avatar').textContent = signedIn ? state.profile.username[0].toUpperCase() : '?';
  if (signedIn) {
    $('#accountName').textContent = state.profile.username;
    $('#accountDeliveries').textContent = state.profile.deliveries || 0;
    $('#accountEarned').textContent = `$${Number(state.profile.earned || 0).toLocaleString()}`;
  }
}
async function restoreProfile() {
  if (!state.token) return updateAccount();
  try { const result = await api('/api/me'); state.profile = result.player; syncStats(); }
  catch (_) { state.token = ''; localStorage.removeItem('longhaul-token'); state.profile = null; }
  updateAccount();
}
function syncStats() {
  if (!state.profile) return;
  state.money = 12450 + Number(state.profile.earned || 0);
  state.deliveries = Number(state.profile.deliveries || 0);
  state.earned = Number(state.profile.earned || 0);
  $('#moneyValue').textContent = state.money.toLocaleString();
  $('#deliveryCount').textContent = String(state.deliveries).padStart(2, '0');
  updateAccount();
}
$$('[data-auth-tab]').forEach(button => button.addEventListener('click', () => {
  state.authMode = button.dataset.authTab;
  $$('[data-auth-tab]').forEach(b => b.classList.toggle('active', b === button));
  $('#authSubmit').innerHTML = state.authMode === 'login' ? 'SIGN IN TO THE ROAD <span>→</span>' : 'CREATE DRIVER ACCOUNT <span>→</span>';
  $('#authForm [name="password"]').autocomplete = state.authMode === 'login' ? 'current-password' : 'new-password';
  $('#authMessage').textContent = '';
}));
$('#authForm').addEventListener('submit', async event => {
  event.preventDefault(); const form = new FormData(event.currentTarget); const message = $('#authMessage');
  message.textContent = state.authMode === 'login' ? 'Signing in…' : 'Creating your driver profile…';
  try {
    const result = await api(`/api/auth/${state.authMode}`, { method: 'POST', body: JSON.stringify({ username: form.get('username'), password: form.get('password') }) });
    state.token = result.token; state.profile = result.player; localStorage.setItem('longhaul-token', state.token); syncStats(); updateAccount(); notify(`Welcome to the road, ${state.profile.username}.`); loadLeaderboard();
  } catch (error) { message.textContent = error.message; }
});
$('#profileBtn').addEventListener('click', () => showScreen('account'));
$('#signOutBtn').addEventListener('click', async () => { try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch (_) {} state.token=''; state.profile=null; localStorage.removeItem('longhaul-token'); updateAccount(); notify('Signed out.'); });
$('#deleteAccountBtn').addEventListener('click', async () => {
  if (!window.confirm('Permanently delete your driver account, delivery record, and leaderboard entry? This cannot be undone.')) return;
  try { await api('/api/account', { method: 'DELETE' }); state.token=''; state.profile=null; localStorage.removeItem('longhaul-token'); updateAccount(); loadLeaderboard(); notify('Your account has been deleted.'); }
  catch (error) { notify(error.message); }
});

let leaderboardSource;
async function loadLeaderboard() {
  try {
    const result = await api('/api/leaderboard'); renderLeaderboard(result.players || []);
    $('#leaderboardStatus').textContent = 'CONNECTED · LIVE UPDATES';
    if (!leaderboardSource) {
      leaderboardSource = new EventSource('/api/leaderboard/stream');
      leaderboardSource.addEventListener('leaderboard', event => { try { renderLeaderboard(JSON.parse(event.data).players || []); $('#leaderboardStatus').textContent = 'CONNECTED · LIVE UPDATES'; } catch (_) {} });
      leaderboardSource.onerror = () => { $('#leaderboardStatus').textContent = 'RECONNECTING TO DRIVER NETWORK'; };
    }
  } catch (_) { $('#leaderboardStatus').textContent = 'START THE LOCAL GAME SERVER TO CONNECT'; $('#leaderboardRows').innerHTML = '<div class="loading-row">The driver network is offline. Start this game with <b>npm start</b>, then reload.</div>'; }
}
function renderLeaderboard(players) {
  const target = $('#leaderboardRows');
  if (!players.length) { target.innerHTML = '<div class="loading-row">No drivers on the board yet. Create an account and complete your first haul.</div>'; return; }
  target.innerHTML = players.map((p,index) => `<div class="leader-row"><span class="leader-rank">${String(index+1).padStart(2,'0')}</span><span class="driver-cell"><span class="driver-avatar">${escapeHtml(p.username[0].toUpperCase())}</span><span>${escapeHtml(p.username)}<small>LONG HAUL DRIVER</small></span></span><span class="presence ${p.status === 'online' ? '' : 'offline'}"><i></i>${p.status === 'online' ? 'ON THE ROAD' : 'OFFLINE'}</span><span>${Number(p.deliveries || 0).toLocaleString()}</span><span>$${Number(p.earned || 0).toLocaleString()}</span></div>`).join('');
}
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])); }

function buildScene() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
  scene = new THREE.Scene(); scene.background = new THREE.Color('#afc5c0'); scene.fog = new THREE.FogExp2('#afc5c0', .0019);
  camera = new THREE.PerspectiveCamera(66, innerWidth/innerHeight, .1, 2000);
  worldRoot = new THREE.Group(); scene.add(worldRoot);
  hemiLight = new THREE.HemisphereLight('#dceef2','#4a5744',1.9); scene.add(hemiLight);
  sunLight = new THREE.DirectionalLight('#fff0ce',3.1); sunLight.position.set(-110,145,-95); sunLight.castShadow=true; sunLight.shadow.mapSize.set(2048,2048); sunLight.shadow.camera.left=-100; sunLight.shadow.camera.right=100; sunLight.shadow.camera.top=120; sunLight.shadow.camera.bottom=-70; scene.add(sunLight);
  textureLoader = new THREE.TextureLoader();
  modelLoader = new GLTFLoader(); modelLoader.setMeshoptDecoder(MeshoptDecoder);
  pmremGenerator = new THREE.PMREMGenerator(renderer); pmremGenerator.compileEquirectangularShader();
  const groundTexture=textureLoader.load('/assets/textures/ground.webp');groundTexture.wrapS=groundTexture.wrapT=THREE.RepeatWrapping;groundTexture.repeat.set(60,160);groundTexture.colorSpace=THREE.SRGBColorSpace;
  groundMaterial = new THREE.MeshStandardMaterial({color:'#485848',map:groundTexture,roughness:1});
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1000,2600),groundMaterial); ground.rotation.x=-Math.PI/2; ground.position.set(0,-.26,-850); ground.receiveShadow=true; worldRoot.add(ground);
  const asphalt=textureLoader.load('/assets/textures/asphalt_c.webp');asphalt.wrapS=asphalt.wrapT=THREE.RepeatWrapping;asphalt.repeat.set(5,220);asphalt.colorSpace=THREE.SRGBColorSpace;
  const asphaltNormal=textureLoader.load('/assets/textures/asphalt_n.webp');asphaltNormal.wrapS=asphaltNormal.wrapT=THREE.RepeatWrapping;asphaltNormal.repeat.copy(asphalt.repeat);
  roadMaterial=new THREE.MeshStandardMaterial({color:'#303536',map:asphalt,normalMap:asphaltNormal,normalScale:new THREE.Vector2(.25,.25),roughness:.9,metalness:.02});
  roadMesh=new THREE.Mesh(new THREE.PlaneGeometry(19,2600),roadMaterial); roadMesh.rotation.x=-Math.PI/2; roadMesh.position.set(0,-.2,-850); roadMesh.receiveShadow=true; worldRoot.add(roadMesh);
  const shoulderMat=new THREE.MeshStandardMaterial({color:'#aaa48a',roughness:.95});
  for (const x of [-10,10]) { const shoulder=new THREE.Mesh(new THREE.BoxGeometry(.75,.16,2600),shoulderMat); shoulder.position.set(x,-.13,-850); worldRoot.add(shoulder); }
  const lineMat=new THREE.MeshStandardMaterial({color:'#e6d9b6',emissive:'#242218'});
  for(let z=100;z>-1500;z-=17){const marker=new THREE.Mesh(new THREE.BoxGeometry(.17,.028,6.8),lineMat);marker.position.set(0,-.078,z);worldRoot.add(marker);roadMarkers.push(marker);}
  const treeMats=['#2b4936','#34513a','#436048','#6c7751'].map(color=>new THREE.MeshStandardMaterial({color,roughness:1}));
  const redwood=new THREE.Group();mapGroups.redwood=redwood;worldRoot.add(redwood);
  for(let side of [-1,1]) for(let i=0;i<11;i++) { const width=52+Math.random()*35,height=48+Math.random()*75; const ridge=new THREE.Mesh(new THREE.ConeGeometry(width,height,5),new THREE.MeshStandardMaterial({color:new THREE.Color().setHSL(.30+Math.random()*.05,.24,.22+Math.random()*.12),roughness:1})); ridge.position.set(side*(105+i*42),height*.37,-100-i*82); ridge.rotation.y=Math.random()*Math.PI; redwood.add(ridge); }
  for(let side of [-1,1]) for(let i=0;i<110;i++) { const z=160-i*11-Math.random()*9; const x=side*(14+Math.random()*72); const size=2.3+Math.random()*5.2; const group=new THREE.Group(); const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.22*size,.38*size,2.5*size,5),new THREE.MeshStandardMaterial({color:'#534737',roughness:1}));trunk.position.y=1.25*size;group.add(trunk); for(let tier=0;tier<3;tier++){const crown=new THREE.Mesh(new THREE.ConeGeometry(size*(.75-tier*.11),size*1.55,7),treeMats[Math.floor(Math.random()*treeMats.length)]);crown.position.y=(2+tier*.78)*size;group.add(crown);} group.position.set(x,0,z);group.castShadow=true;redwood.add(group);trees.push(group); }
  const desert=new THREE.Group();mapGroups.desert=desert;worldRoot.add(desert);
  for(let side of [-1,1])for(let i=0;i<18;i++){const h=30+Math.random()*80,w=28+Math.random()*60;const dune=new THREE.Mesh(new THREE.ConeGeometry(w,h,6),new THREE.MeshStandardMaterial({color:i%2?'#95704a':'#a98155',roughness:1}));dune.position.set(side*(75+i*34),h*.38,-100-i*85);dune.rotation.y=Math.random()*3;desert.add(dune);}
  for(let side of [-1,1])for(let i=0;i<28;i++){const x=side*(18+Math.random()*65),z=80-i*43;const cactus=new THREE.Group(),green=new THREE.MeshStandardMaterial({color:'#52754a',roughness:.85});const stem=new THREE.Mesh(new THREE.CylinderGeometry(.28,.34,3.6,9),green);stem.position.y=1.8;cactus.add(stem);for(const direction of [-1,1]){const arm=new THREE.Mesh(new THREE.CylinderGeometry(.16,.2,1.2,8),green);arm.position.set(direction*.48,2,.02);arm.rotation.z=direction*.75;cactus.add(arm);}cactus.position.set(x,0,z);desert.add(cactus);}
  const city=new THREE.Group();mapGroups.city=city;worldRoot.add(city);
  for(let side of [-1,1])for(let i=0;i<22;i++){const h=10+Math.random()*46,w=8+Math.random()*13,d=12+Math.random()*25,x=side*(20+Math.random()*75),z=70-i*72;const building=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshStandardMaterial({color:i%3?'#546168':'#665e55',roughness:.85,metalness:.08}));building.position.set(x,h/2-.15,z);building.castShadow=true;building.receiveShadow=true;city.add(building);const rows=Math.max(2,Math.floor(h/5));for(let row=0;row<rows;row++)for(const face of [-1,1]){const windowMesh=new THREE.Mesh(new THREE.BoxGeometry(.18,1.05,d*.45),new THREE.MeshStandardMaterial({color:'#c5d2c3',emissive:'#526665',emissiveIntensity:.28,roughness:.5}));windowMesh.position.set(x+face*(w/2+.01),1.5+row*4.2,z);city.add(windowMesh);}}
  createRain();createTruck();createPlayer();applyMap(state.map);setTime(state.time);setWeather(state.weather);applyGraphics(state.quality);updateTruckModel();setTimeout(loadTrafficAssets,1200);
  window.addEventListener('resize',resizeScene);
  requestAnimationFrame(frame);
}
function resizeScene(){if(!renderer)return;renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();}
function applyGraphics(quality){state.quality=quality;const autoLow=(navigator.hardwareConcurrency||8)<=4||(navigator.deviceMemory||8)<=4||matchMedia('(pointer: coarse)').matches;const resolved=quality==='auto'?(autoLow?'medium':'high'):quality;const settings={medium:{ratio:1.15,shadow:1024},high:{ratio:1.55,shadow:2048},ultra:{ratio:1.85,shadow:3072}}[resolved]||{ratio:1.15,shadow:1024};renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,settings.ratio));renderer.setSize(innerWidth,innerHeight);renderer.shadowMap.enabled=resolved!=='medium';sunLight.shadow.mapSize.set(settings.shadow,settings.shadow);sunLight.shadow.map?.dispose();sunLight.shadow.map=null;sunLight.shadow.needsUpdate=true;$$('[data-quality]').forEach(button=>button.classList.toggle('selected',button.dataset.quality===quality));}
function applyMap(mapId){if(!mapDetails[mapId])return;state.map=mapId;for(const [id,group] of Object.entries(mapGroups))group.visible=id===mapId;const info=mapDetails[mapId];if(scene){scene.fog.color.set(info.fog);groundMaterial.color.set(info.ground);roadMaterial.color.set(info.road);}$('#mapTitle').textContent=info.title;$('#mapPanelTitle').textContent=info.title.toUpperCase();$('#worldLabel').textContent=info.world;$('#driveArea').textContent=info.area;$('#mapArt').style.backgroundImage=`url('assets/maps/${info.image}')`;$$('[data-map]').forEach(button=>button.classList.toggle('selected',button.dataset.map===mapId));}
let skyCache=new Map(),skyRequest=0;
function loadSky(){if(!scene)return;const key=state.weather==='rain'||state.weather==='fog'?'overcast':state.time==='night'?'night':state.time==='dusk'||state.time==='dawn'?'sunset':'day';if(skyCache.has(key)){scene.background=skyCache.get(key).background;scene.environment=skyCache.get(key).environment;return;}const request=++skyRequest;textureLoader.load(`/assets/hdri/${key}_sky_small.webp`,texture=>{texture.mapping=THREE.EquirectangularReflectionMapping;texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=renderer.capabilities.getMaxAnisotropy();const env=pmremGenerator.fromEquirectangular(texture).texture;skyCache.set(key,{background:texture,environment:env});if(request===skyRequest){scene.background=texture;scene.environment=env;}},undefined,()=>{});}
function setWeather(weather){state.weather=weather;if(!scene)return;const fog={clear:.0019,rain:.0038,fog:.0105}[weather]||.0019;scene.fog.density=fog;rainPoints.visible=weather==='rain';roadMaterial.roughness=weather==='rain'?.28:.9;roadMaterial.metalness=weather==='rain'?.18:.02;sunLight.intensity=weather==='rain'?.85:state.time==='night'?.55:state.time==='day'?3.1:1.7;hemiLight.intensity=weather==='fog'?.78:state.time==='night'?.35:1.9;$('#weatherLabel').textContent=weather==='rain'?'RAIN':weather==='fog'?'FOG':'CLEAR SKIES';$('#weatherIcon').textContent=weather==='rain'?'☂':weather==='fog'?'≋':'☀';loadSky();}
function createRain(){const positions=new Float32Array(900*3);rainVelocities=new Float32Array(900);for(let i=0;i<900;i++){positions[i*3]=(Math.random()-.5)*70;positions[i*3+1]=Math.random()*35;positions[i*3+2]=-Math.random()*180;rainVelocities[i]=13+Math.random()*18;}const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));rainPoints=new THREE.Points(geometry,new THREE.PointsMaterial({color:'#c4e7f1',size:.09,transparent:true,opacity:.55,depthWrite:false}));rainPoints.visible=false;worldRoot.add(rainPoints);}
function loadTruckAsset(rig){const files={western:'box-delivery-truck.glb',kenworth:'tipper-dump-truck.glb'},file=files[rig];if(!file||vehicleModels[rig]||loadingVehicleAssets.has(rig))return;loadingVehicleAssets.add(rig);modelLoader.load(`/assets/models/${file}`,gltf=>{const model=gltf.scene;model.userData.fleetRig=rig;model.traverse(object=>{if(object.isMesh){object.castShadow=true;object.receiveShadow=true;for(const material of (Array.isArray(object.material)?object.material:[object.material]))if(material)material.envMapIntensity=1.1;}});truck.add(model);vehicleModels[rig]=model;loadingVehicleAssets.delete(rig);updateTruckModel();},undefined,error=>{loadingVehicleAssets.delete(rig);console.warn(`Could not load ${file}:`,error);notify('Truck model could not load; keeping the custom rig visible.');});}
function loadTrafficAssets(){modelLoader.load('/assets/models/city-taxi.glb',gltf=>{const source=gltf.scene;for(let i=0;i<10;i++){const model=source.clone(true),oncoming=i%2===0;model.scale.setScalar(.95+Math.random()*.12);model.rotation.y=oncoming?Math.PI:0;model.traverse(object=>{if(object.isMesh){object.castShadow=false;object.receiveShadow=false;}});model.position.set(oncoming?-4.5:4.5,0,-135-i*96);worldRoot.add(model);traffic.push({model,oncoming,speed:34+Math.random()*46,cooldown:0});}},undefined,error=>console.warn('Traffic models could not load:',error));}
function updateTraffic(dt){for(const vehicle of traffic){const relativeKmh=state.screen==='drive'&&state.engine?(vehicle.oncoming?state.speed+vehicle.speed:state.speed-vehicle.speed):0;vehicle.model.position.z+=relativeKmh/3.6*dt;if(vehicle.model.position.z>truck.position.z+90){vehicle.model.position.z-=1050;vehicle.speed=34+Math.random()*46;}if(state.screen==='drive'&&state.engine&&state.collisionCooldown<=0&&Math.abs(vehicle.model.position.z-truck.position.z)<3.8&&Math.abs(vehicle.model.position.x-truck.position.x)<2.7){state.condition=Math.max(0,state.condition-28);state.speed*=.35;state.collisionCooldown=2.2;vehicle.model.position.z-=120;notify('Traffic contact — cargo and truck condition damaged.');if(state.activeMission)state.activeMission.damage=(state.activeMission.damage||0)+.2;}}}
function mat(color,roughness=.55,metalness=.05){return new THREE.MeshStandardMaterial({color,roughness,metalness});}
function box(parent,w,h,d,x,y,z,material,cast=true){const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);mesh.position.set(x,y,z);mesh.castShadow=cast;mesh.receiveShadow=true;parent.add(mesh);return mesh;}
function createTruck(){
  truck=new THREE.Group();worldRoot.add(truck);
  const bodyMat=mat(paints[state.paint][1],.32,.3), trim=mat('#19201d',.45,.34), chrome=mat('#aeb8b0',.2,.8), glass=new THREE.MeshPhysicalMaterial({color:'#23343a',roughness:.16,metalness:.25,transparent:true,opacity:.73}), rubber=mat('#151918',.87), lightMat=new THREE.MeshStandardMaterial({color:'#fff0bd',emissive:'#ffdf8b',emissiveIntensity:state.lights==='standard'?.2:1.6});
  truck.userData={bodyMat,trim,chrome,glass,rubber,lightMat};
  box(truck,2.35,1.02,7.2,0,1.55,1.05,bodyMat); // chassis
  box(truck,2.2,.22,9,0,.78,1,trim);
  // Hood and elevated cabin: the front of the truck points toward negative Z.
  const hood=box(truck,2.22,1.0,3.45,0,2.1,-3.05,bodyMat);truck.userData.hood=hood;
  box(truck,2.35,.17,3.65,0,2.59,-3.05,bodyMat);
  const cab=box(truck,2.23,2.48,3.18,0,2.82,-6.13,bodyMat);truck.userData.cab=cab;
  const sleeper=box(truck,1.92,.66,1.72,0,4.2,-4.98,bodyMat);sleeper.userData.cabinPart='sleeper';
  const luxStripe=box(truck,2.25,.1,2.75,0,3.95,-6.13,mat('#d8cfaa',.32,.4));luxStripe.userData.cabinPart='lux';luxStripe.visible=false;
  const windshield=box(truck,1.88,.03,.95,0,3.22,-7.77,glass,false);windshield.rotation.x=-.12;
  box(truck,2.03,.14,3.2,0,4.1,-6.11,bodyMat);
  box(truck,.06,1.23,2.58,0,2.84,-6.17,trim,false);
  box(truck,2.03,.16,2.8,0,1.56,-6.11,trim);
  box(truck,2.05,.34,.86,0,2.21,-5.12,trim);
  const steeringWheel=new THREE.Mesh(new THREE.TorusGeometry(.42,.055,8,24),chrome);steeringWheel.position.set(-.42,2.56,-5.64);steeringWheel.rotation.x=.13;steeringWheel.castShadow=true;truck.add(steeringWheel);
  for(const side of [-1,1]) {
    const window=new THREE.Mesh(new THREE.BoxGeometry(.028,1.16,1.65),glass);window.position.set(side*1.13,3.22,-6.17);window.castShadow=true;truck.add(window);
    box(truck,.1,.13,.16,side*1.18,2.57,-7.57,chrome);
    const mirrorStem=box(truck,.09,.76,.09,side*1.28,3.05,-7.34,chrome);mirrorStem.rotation.x=.12;
    box(truck,.25,.42,.16,side*1.31,3.4,-7.4,trim);
    box(truck,.13,.17,.14,side*1.13,2.21,-4.65,chrome);
    const lamp=box(truck,.34,.2,.12,side*.82,1.9,-4.81,lightMat);lampMeshes.push(lamp);
    const beam=new THREE.SpotLight('#fff0bc',state.lights==='standard'?1.1:2.6,145,.31,.5,1.15);beam.position.set(side*.75,1.95,-4.9);beam.target.position.set(side*.9,.25,-72);truck.add(beam);truck.add(beam.target);beam.userData.headlight=true;lampMeshes.push(beam);
    box(truck,.15,.32,.13,side*1.02,2.08,-4.83,mat('#c24936'));
    for(const z of [-3.65,2.35,4.05]) { const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.57,.57,.35,18),rubber);wheel.rotation.z=Math.PI/2;wheel.position.set(side*1.28,.74,z);wheel.castShadow=true;truck.add(wheel);const hub=new THREE.Mesh(new THREE.CylinderGeometry(.25,.25,.36,14),chrome);hub.rotation.z=Math.PI/2;hub.position.copy(wheel.position);truck.add(hub);wheelMeshes.push(wheel); }
  }
  // Grille, bumper, fuel tanks, steps, exhaust and mirror-bright strips.
  box(truck,1.18,.5,.11,0,2.09,-4.87,trim);box(truck,2.4,.26,.42,0,1.44,-4.96,chrome);box(truck,.92,.09,.05,0,2.15,-4.94,chrome);
  for(let i=0;i<5;i++)box(truck,.78,.035,.035,0,1.91+i*.075,-4.94,chrome,false);
  for(const side of [-1,1]){box(truck,.5,.42,1.1,side*1.36,1.24,.02,chrome);box(truck,.52,.16,1.4,side*1.33,2.23,-6.1,trim);const stack=new THREE.Mesh(new THREE.CylinderGeometry(.11,.15,2.2,10),chrome);stack.position.set(side*1.12,2.27,-4.65);stack.castShadow=true;truck.add(stack);}
  const trailer=new THREE.Group();truck.add(trailer);truck.userData.trailer=trailer;box(trailer,2.45,3.25,14.2,0,3.12,4.0,mat('#bfc7b8',.75,.12));box(trailer,2.52,.18,14.34,0,1.49,4,trim);for(const side of [-1,1]){box(trailer,.06,2.92,13.5,side*1.25,3.12,4,mat('#a4afa1',.6,.2),false);for(const z of [-1,2,5]){const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.5,.5,.3,16),rubber);wheel.rotation.z=Math.PI/2;wheel.position.set(side*1.34,.74,z);trailer.add(wheel);wheelMeshes.push(wheel);}}
  box(truck,1.95,.12,.55,0,4.79,-6.14,trim);truck.position.set(state.truckX,0,0);
}
function createPlayer(){player=new THREE.Group();const coat=mat('#d0df7c'), dark=mat('#263129');const body=new THREE.Mesh(new THREE.CapsuleGeometry(.3,.85,4,8),coat);body.position.y=1.1;body.castShadow=true;player.add(body);const head=new THREE.Mesh(new THREE.SphereGeometry(.22,12,9),mat('#bc8f70'));head.position.y=1.85;player.add(head);box(player,.65,.13,.34,0,1.05,.16,dark);player.visible=false;worldRoot.add(player);player.position.set(2.5,0,.8);}
function updateTruckModel(){
  if(!truck)return;
  if(state.rig!=='cascadia'&&!vehicleModels[state.rig])loadTruckAsset(state.rig);
  const data=rigs[state.rig];truck.userData.bodyMat.color.set(paints[state.paint]?.[1]||data[2]);
  truck.userData.hood.scale.z=state.rig==='kenworth'?1.23:state.rig==='western'?1.08:1;
  truck.userData.cab.scale.x=state.rig==='western'?1.04:1;
  truck.userData.trailer.visible=true;truck.userData.trailer.scale.z=state.rig==='kenworth'?1.12:1;
  for(const lamp of lampMeshes){if(lamp.material){lamp.material.emissiveIntensity=state.lights==='standard'?.2:state.lights==='led'?2.5:1.2;lamp.material.color.set(state.lights==='led'?'#dcecff':'#fff0bd');}if(lamp.isSpotLight){lamp.intensity=state.lights==='standard'?1.1:2.6;lamp.visible=state.time==='night'||state.lights!=='standard';}}
  const useAsset=!!vehicleModels[state.rig];
  truck.children.forEach(child=>{if(child.userData?.fleetRig){child.visible=child.userData.fleetRig===state.rig;child.traverse(object=>{if(object.isMesh&&object.name.startsWith('body_'))for(const material of (Array.isArray(object.material)?object.material:[object.material]))if(material?.color)material.color.set(paints[state.paint][1]);});}else{child.visible=!useAsset;if(child.userData?.cabinPart==='sleeper')child.visible=!useAsset&&state.cabin!=='day';if(child.userData?.cabinPart==='lux')child.visible=!useAsset&&state.cabin==='lux';if(child.geometry?.type==='CylinderGeometry'&&child.geometry.parameters?.radiusTop>=.5){child.scale.setScalar(state.tyres==='heavy'?1.22:state.tyres==='allterrain'?1.12:1);}}});
  $('#customTruckName').textContent=data[0];$('#homeTruckName').textContent=data[0];$('#configValue').textContent=data[1].toLocaleString();
}
function setTime(time){state.time=time;if(!scene)return;const presets={dawn:['#f2bb78',1.15],day:['#fff0ce',1.9],dusk:['#e49c69',.95],night:['#aab9db',.35]};const [light,intensity]=presets[time];sunLight.color.set(light);sunLight.intensity=state.weather==='rain'?.85:time==='night'?.55:time==='day'?3.1:intensity;hemiLight.intensity=state.weather==='fog'?.78:time==='night'?.35:1.9;scene.fog.color.set(mapDetails[state.map].fog);loadSky();document.documentElement.style.setProperty('--truck-color',paints[state.paint]?.[1]||'#b6c4a6');if(truck)updateTruckModel();const labels={dawn:'06:15 AM',day:'08:42 AM',dusk:'06:35 PM',night:'11:08 PM'};$('#clockLabel').textContent=labels[time];}
function frame(now){requestAnimationFrame(frame);const dt=Math.min((now-lastFrame)/1000,.05);lastFrame=now;updateSimulation(dt);renderer.render(scene,camera);}
function updateSimulation(dt){
  if(!truck)return;
  if(state.collisionCooldown>0)state.collisionCooldown=Math.max(0,state.collisionCooldown-dt);
  updateTraffic(dt);
  if(state.weather==='rain'&&rainPoints){const positions=rainPoints.geometry.attributes.position;for(let i=0;i<positions.count;i++){let y=positions.getY(i)-rainVelocities[i]*dt;if(y<0){y=24+Math.random()*14;positions.setX(i,(Math.random()-.5)*70);positions.setZ(i,-Math.random()*180);}positions.setY(i,y);}positions.needsUpdate=true;}
  if(state.mode==='timetrial'&&state.screen==='drive'&&state.engine&&!$('#pausePanel').classList.contains('open')){state.trialTime=Math.max(0,state.trialTime-dt);if(state.trialTime===0){state.mode='free';state.engine=false;state.speed=0;notify('Time trial complete — the road is yours again.');}}
  let throttle=0;if(state.screen==='drive'&&!$('#pausePanel').classList.contains('open')){
    if(state.onFoot){const walk=(keys.has('w')?1:0)-(keys.has('s')?1:0);const sideways=(keys.has('d')?1:0)-(keys.has('a')?1:0);state.playerZ-=walk*dt*5;state.playerX+=sideways*dt*5;state.playerX=Math.max(-8,Math.min(8,state.playerX));player.position.set(state.playerX,0,state.playerZ);}
    else {throttle=(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0);if(state.engine){state.speed+=throttle*(state.assist==='realistic'?23:34)*dt;if(!throttle)state.speed-=Math.sign(state.speed)*8*dt;}else state.speed=Math.max(0,state.speed-16*dt);state.speed=Math.max(0,Math.min(state.speed,120));const steering=(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0);state.steer+=(steering-state.steer)*Math.min(1,dt*5);truck.rotation.y=-state.steer*Math.min(state.speed/90,.8)*.11;state.truckX=Math.max(-6,Math.min(6,state.truckX+state.steer*dt*Math.min(state.speed/28,1.4)));truck.position.x=state.truckX;if(state.engine&&state.speed>0){const movement=state.speed/3.6*dt;truck.position.z-=movement;state.distance+=movement/1000*2.3;state.fuel=Math.max(0,state.fuel-movement*.0007);if(Math.abs(state.truckX)>4.8)state.condition=Math.max(0,state.condition-dt*.13);if(state.activeMission){state.activeMission.remaining-=movement/1000*2.3;$('#distanceLabel').textContent=`${Math.max(0,state.activeMission.remaining).toFixed(1)} mi remaining`;if(state.activeMission.remaining<=0)completeMission();}}}
  }
  if(truck.position.z < -740){const delta=660;truck.position.z+=delta;state.distance+=delta/1000;for(const group of Object.values(mapGroups))group.position.z+=delta;for(const mark of roadMarkers)mark.position.z+=delta;}
  $('#speedValue').textContent=String(Math.round(state.speed)).padStart(2,'0');$('#cockpitSpeed').textContent=String(Math.round(state.speed)).padStart(2,'0');$('#driveModeLabel').textContent=state.mode==='career'?'DELIVERY CAREER':state.mode==='timetrial'?`TIME TRIAL · ${Math.ceil(state.trialTime)}s`:'FREE ROAM';$('#gearValue').textContent=state.engine?(state.speed<1?'N':`D${Math.min(10,Math.max(1,Math.ceil(state.speed/13)))}`):'N';$('#engineState').textContent=state.engine?'ENGINE RUNNING':'ENGINE OFF';$('#speedBar').style.width=`${Math.min(100,state.speed/120*100)}%`;$('#fuelLabel').textContent=`FUEL ${Math.round(state.fuel)}%`;
  $('#conditionValue').textContent=Math.round(state.condition);$('#conditionBar').style.width=`${state.condition}%`;
  const onFoot=state.screen==='drive'&&state.onFoot;player.visible=onFoot;
  const firstPerson=state.screen==='drive'&&state.camera==='first'&&!onFoot,activeAsset=vehicleModels[state.rig];truck.userData.cab.visible=!firstPerson&&!activeAsset;if(activeAsset)activeAsset.visible=!firstPerson;$('#drive').classList.toggle('in-cabin',firstPerson);
  if(firstPerson){const seat=state.rig==='cascadia'?{y:3.25,z:5.6}:state.rig==='western'?{y:2.05,z:2.16}:{y:2.3,z:2.67};camera.position.set(truck.position.x-.45,seat.y,truck.position.z-seat.z);camera.lookAt(truck.position.x,seat.y-.1,truck.position.z-24);}else if(onFoot){camera.position.set(player.position.x+4,4.2,player.position.z+7);camera.lookAt(player.position.x,1,player.position.z-8);}else if(state.screen==='home'||state.screen==='garage'){camera.position.lerp(new THREE.Vector3(truck.position.x+10.5,6.1,truck.position.z+15),.065);camera.lookAt(truck.position.x,1.9,truck.position.z-1.2);}else{camera.position.lerp(new THREE.Vector3(truck.position.x+state.steer*1.6,7.5,truck.position.z+17),.085);camera.lookAt(truck.position.x*.25,2.0,truck.position.z-9);}
  if(state.engine&&state.sound&&engineAudio?.gain){engineAudio.gain.gain.setTargetAtTime(.025+state.speed*.0005,engineAudio.context.currentTime,.12);engineAudio.osc.frequency.setTargetAtTime(36+state.speed*.7,engineAudio.context.currentTime,.15);}else if(engineAudio?.gain){engineAudio.gain.gain.setTargetAtTime(0,engineAudio.context.currentTime,.12);}
}
const keys=new Set();window.addEventListener('keydown',event=>{if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' '].includes(event.key))event.preventDefault();keys.add(event.key.toLowerCase());if(event.repeat)return;if(event.key.toLowerCase()==='c'){state.camera=state.camera==='third'?'first':'third';notify(state.camera==='third'?'Chase camera':'Cabin camera');}if(event.key.toLowerCase()==='e'&&state.screen==='drive')toggleEnterExit();if(event.key==='Escape'&&state.screen==='drive')togglePause();});window.addEventListener('keyup',event=>keys.delete(event.key.toLowerCase()));window.addEventListener('blur',()=>keys.clear());
function toggleEnterExit(){if(state.onFoot){if(Math.hypot(state.playerX-state.truckX,state.playerZ-truck.position.z)<12){state.onFoot=false;notify('Back behind the wheel.');}else notify('Walk closer to your truck to get in.');return;}if(state.speed>2){notify('Bring the truck to a stop before stepping out.');return;}state.onFoot=true;state.playerX=state.truckX+2.7;state.playerZ=truck.position.z+1.2;player.position.set(state.playerX,0,state.playerZ);notify('You stepped out of the cab.');}
function togglePause(){if(state.onFoot){notify('Get back in the truck before pausing.');return;}$('#pausePanel').classList.toggle('open');if($('#pausePanel').classList.contains('open'))state.speed=0;}
$('#startEngineBtn').addEventListener('click',()=>{state.engine=!state.engine;$('#startEngineBtn b').textContent=state.engine?'STOP ENGINE':'START ENGINE';$('#startEngineBtn small').textContent=state.engine?'E TO STEP OUT':'CLICK TO IGNITE';if(state.engine){ensureEngineAudio();notify('Engine started. Ready when you are.');}else{state.speed=0;notify('Engine off.');}});$('#pauseBtn').addEventListener('click',togglePause);$('#resumeBtn').addEventListener('click',()=>$('#pausePanel').classList.remove('open'));$('#mapBtn').addEventListener('click',()=>$('#mapPanel').classList.toggle('open'));$$('[data-close]').forEach(b=>b.addEventListener('click',()=>$('#'+b.dataset.close).classList.remove('open')));$('#toastClose').addEventListener('click',()=>$('#missionToast').classList.remove('show'));
function ensureEngineAudio(){if(engineAudio||!state.sound)return;try{const context=new AudioContext();const osc=context.createOscillator();const gain=context.createGain();osc.type='sawtooth';osc.frequency.value=36;gain.gain.value=.025;osc.connect(gain).connect(context.destination);osc.start();engineAudio={context,osc,gain};}catch(_) {}}
$('#soundBtn').addEventListener('click',()=>{state.sound=!state.sound;$('#soundBtn').textContent=state.sound?'♫':'♪';if(state.sound&&state.engine)ensureEngineAudio();notify(state.sound?'Engine audio on':'Engine audio muted');});

function renderOptions(tab){const items=options[tab]||options.paint;$('#optionGrid').innerHTML=items.map(([id,label,swatch])=>{const selected=state[tab]===id;return `<button class="option-choice ${selected?'selected':''}" data-option="${id}" data-category="${tab}"><span class="choice-dot" style="background:${tab==='paint'?swatch:'#b9c779'}">${tab==='paint'?'':swatch}</span><b>${label}</b><small>${selected?'INSTALLED':'SELECT OPTION'}</small></button>`;}).join('');$$('.option-choice').forEach(button=>button.addEventListener('click',()=>{const category=button.dataset.category,id=button.dataset.option;state[category]=id;renderOptions(tab);if(category==='paint'){document.documentElement.style.setProperty('--truck-color',paints[id][1]);updateTruckModel();}else if(category==='lights'||category==='cabin'||category==='tyres')updateTruckModel();}));}
$$('.custom-tab').forEach(button=>button.addEventListener('click',()=>{$$('.custom-tab').forEach(b=>b.classList.toggle('active',b===button));renderOptions(button.dataset.tab);}));
$$('.rig-option').forEach(button=>button.addEventListener('click',()=>{const rig=button.dataset.rig;const cost=rig==='western'?24000:32000;if(!state.owned.includes(rig)){if(state.money<cost){notify(`You need $${(cost-state.money).toLocaleString()} more for this rig.`);return;}state.money-=cost;state.owned.push(rig);localStorage.setItem('longhaul-owned-rigs',JSON.stringify(state.owned));button.classList.remove('locked');button.querySelector('i').textContent='OWNED';$('#moneyValue').textContent=state.money.toLocaleString();notify(`${rigs[rig][0]} added to your fleet.`);}state.rig=rig;$$('.rig-option').forEach(b=>b.classList.toggle('selected',b===button));updateTruckModel();}));
$$('.rig-option').forEach(button=>{const rig=button.dataset.rig;if(state.owned.includes(rig)){button.classList.remove('locked');button.querySelector('i').textContent='OWNED';}});
$('#cleanTruck').addEventListener('click',()=>{state.condition=100;$('#conditionValue').textContent='100';$('#conditionBar').style.width='100%';notify('Your truck is clean and ready for the road.');});
$('#saveConfig').addEventListener('click',()=>{localStorage.setItem('longhaul-config',JSON.stringify({rig:state.rig,paint:state.paint,lights:state.lights,cabin:state.cabin,tyres:state.tyres}));notify('Configuration saved.');});
$$('[data-time]').forEach(button=>button.addEventListener('click',()=>{$$('[data-time]').forEach(b=>b.classList.toggle('selected',b===button));setTime(button.dataset.time);}));
$$('[data-map]').forEach(button=>button.addEventListener('click',()=>applyMap(button.dataset.map)));
$$('[data-weather]').forEach(button=>button.addEventListener('click',()=>{$$('[data-weather]').forEach(b=>b.classList.toggle('selected',b===button));setWeather(button.dataset.weather);notify(`${button.dataset.weather.toUpperCase()} weather selected.`);}));
$$('[data-quality]').forEach(button=>button.addEventListener('click',()=>{applyGraphics(button.dataset.quality);localStorage.setItem('longhaul-quality',button.dataset.quality);notify(`${button.dataset.quality.toUpperCase()} graphics selected.`);}));
$$('[data-mode]').forEach(button=>button.addEventListener('click',()=>{$$('[data-mode]').forEach(b=>b.classList.toggle('selected',b===button));state.mode=button.dataset.mode;state.trialTime=90;notify(state.mode==='timetrial'?'Time trial selected — beat the clock.':state.mode==='career'?'Delivery career selected.':'Free roam selected.');}));
$$('[data-camera]').forEach(button=>button.addEventListener('click',()=>{$$('[data-camera]').forEach(b=>b.classList.toggle('selected',b===button));state.camera=button.dataset.camera;notify(state.camera==='first'?'Cabin camera':'Chase camera');}));
$$('[data-assist]').forEach(button=>button.addEventListener('click',()=>{$$('[data-assist]').forEach(b=>b.classList.toggle('selected',b===button));state.assist=button.dataset.assist;}));
function acceptMission(kind='timber'){
  const missions={timber:{title:'TIMBER TO THE COAST',pay:2850,remaining:42},electronics:{title:'ELECTRONICS TO NORTH RIDGE',pay:1420,remaining:19},produce:{title:'FRESH PRODUCE TO MILLTOWN',pay:980,remaining:14}};
  const mission=missions[kind]||missions.timber;state.mode='career';state.activeMission={...mission,damage:0};$('#waypointLabel').textContent=mission.title;$('#distanceLabel').textContent=`${mission.remaining} mi remaining`;$('#toastTitle').textContent=mission.title;$('#missionToast').classList.add('show');setTimeout(()=>$('#missionToast').classList.remove('show'),3900);showScreen('drive');notify('Delivery accepted. Start your engine and get moving.');
}
$('#acceptMission').addEventListener('click',()=>acceptMission('timber'));$$('[data-mission]').forEach(b=>b.addEventListener('click',()=>acceptMission(b.dataset.mission)));
async function completeMission(){if(!state.activeMission)return;const mission=state.activeMission;state.activeMission=null;$('#waypointLabel').textContent='DELIVERY COMPLETE';$('#distanceLabel').textContent='Cargo delivered safely';state.deliveries++;state.earned+=mission.pay;state.money+=mission.pay;$('#moneyValue').textContent=state.money.toLocaleString();$('#deliveryCount').textContent=String(state.deliveries).padStart(2,'0');$('#toastTitle').textContent=`$${mission.pay.toLocaleString()} earned · great work`;$('#missionToast').classList.add('show');setTimeout(()=>$('#missionToast').classList.remove('show'),5500);if(state.profile){try{const result=await api('/api/score',{method:'POST',body:JSON.stringify({earned:mission.pay,deliveries:1})});state.profile=result.player;syncStats();}catch(error){notify(`Delivery complete. ${error.message}`);}}else notify('Delivery complete. Sign in to save your haul record.');}

// Clock updates independently of the selected lighting preset.
setInterval(()=>{if(state.time==='day'){const d=new Date();$('#clockLabel').textContent=d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});}},30000);
buildScene();restoreProfile();renderOptions('paint');loadLeaderboard();
setInterval(()=>{if(state.profile)api('/api/heartbeat',{method:'POST',body:'{}'}).then(result=>{state.profile=result.player;}).catch(()=>{});},20000);
