// Scope-specific public FuelTiming service worker. Does not cache live prices.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
 event.waitUntil((async()=>{
  let p={};try{p=event.data?.json()||{}}catch{}
  const root=new URL('./',self.registration.scope);
  const valid=/^\d{1,15}$/.test(p.station)&&['E10','U91'].includes(p.grade);
  const target=new URL(root);if(valid){target.searchParams.set('station',p.station);target.searchParams.set('grade',p.grade);target.searchParams.set('tab','dashboard')}
  const fresh=Number.isFinite(p.expires)&&p.expires>Date.now();
  let title='FuelTiming',body='Open FuelTiming to check the latest forecast.',tag='fueltiming-update';
  if(p.kind==='test'&&fresh){title='FuelTiming · Test alert';body='Notifications are working on this device.';tag='fueltiming-test'}
  else if(p.kind==='rise'&&valid&&fresh&&Number.isInteger(p.risk)&&p.risk>=0&&p.risk<=100&&[1,2,3,4,5].includes(p.horizon)){
   title='FuelTiming · Price rise risk';body=p.grade+': Estimated '+p.risk+'% chance of a 10¢/L or larger rise at your followed station over the next '+p.horizon+' daily close'+(p.horizon===1?'':'s')+'. Check current prices.';tag='fueltiming-rise-'+p.station+'-'+p.grade;
  }
  await self.registration.showNotification(title,{body,tag,icon:new URL('icon-192.png',root).href,data:{url:target.href}});
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();event.waitUntil((async()=>{
  const root=new URL('./',self.registration.scope);let target=root;
  try{const u=new URL(event.notification.data.url);if(u.origin===root.origin&&u.pathname===root.pathname)target=u}catch{}
  const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const c of windows){const u=new URL(c.url);if(u.origin===root.origin&&u.pathname.startsWith(root.pathname)){try{await c.navigate(target.href);await c.focus();return}catch{}}}
  await self.clients.openWindow(target.href);
 })());
});
