// Headless DOM-stub test of the generated offline UI's event handlers.
// This is not a browser rendering or visual regression test.
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {test} from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
const html=readFileSync(new URL("scorecard-preview.html",import.meta.url),"utf8");
const source=html.split('<script type="module">')[1].split("</script>")[0];
const storage=new Map();
class Element {
 constructor(){this.value="";this.textContent="";this.children=[];this.hidden=false}
 append(...xs){this.children.push(...xs)}
 appendChild(x){this.append(x);return x}
 replaceChildren(...xs){this.children=[...xs]}
 reset(){}
}
function page(){
 const elements=new Map();
 const doc={getElementById(id){if(!elements.has(id))elements.set(id,new Element());return elements.get(id)},createElement(){return new Element()}};
 const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 const ctx=vm.createContext({document:doc,localStorage,crypto:webcrypto,confirm:()=>true,Intl,Date,console});
 vm.runInContext(source,ctx);return id=>doc.getElementById(id)
}
test("sample stamps, choose deadline, add, start personal card, reload and delete",()=>{
 let $=page();assert.equal($("count").textContent,6);
 $("safe").value="3";$("confirmRange").onclick();assert.match($("horizon").textContent,/Prediction deadline/);
 $("logForm").onsubmit({preventDefault(){},target:$("logForm")});assert.equal($("count").textContent,7);
 assert.match($("horizon").textContent,/Confirm/);
 $("start").onclick();assert.equal($("count").textContent,0);
 $("litres").value="45";$("price").value="169.9";$("type").value="full";
 $("logForm").onsubmit({preventDefault(){},target:$("logForm")});assert.equal($("count").textContent,1);
 $=page();assert.equal($("count").textContent,1);
 $("visits").children[0].children[1].onclick();assert.equal($("count").textContent,0);
});
