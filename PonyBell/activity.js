// Optional page visibility compatibility; no synthetic input or network commands.
(() => {
 let enabled = false;
 const hidden = Object.getOwnPropertyDescriptor(Document.prototype,'hidden');
 const visibility = Object.getOwnPropertyDescriptor(Document.prototype,'visibilityState');
 if (!hidden?.get || !visibility?.get) return;
 const actual = () => hidden.get.call(document);
 try {
 Object.defineProperty(document,'hidden',{configurable:true,get:()=>enabled?false:actual()});
 Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>enabled?'visible':visibility.get.call(document)});
 document.addEventListener('ponybell-activity',e=>{enabled=e.detail===true; document.dispatchEvent(new Event('visibilitychange'));});
 } catch {}
})();
