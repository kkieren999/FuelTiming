import {readFileSync} from "node:fs";
import vm from "node:vm";
import {test} from "node:test";
import assert from "node:assert/strict";
const html=readFileSync(new URL("preview.html",import.meta.url),"utf8");
const source=html.split('<script type="module">')[1].split("</script>")[0];
class E{constructor(){this.value="";this.textContent="";this.children=[];this.dataset={}}append(...xs){this.children.push(...xs)}replaceChildren(...xs){this.children=xs}}
function page(){
 const elements=new Map();const document={getElementById(id){if(!elements.has(id))elements.set(id,new E());return elements.get(id)},createElement(){return new E()}};
 vm.runInContext(source,vm.createContext({document,console,Date}));return id=>document.getElementById(id);
}
test("historical demo uses real compiled policy; range, comparisons and stamps react",()=>{
 const $=page();
 assert.equal($("count").textContent,6);assert.equal($("action").textContent,"CHECK RANGE");assert.equal($("price").textContent,"181.5");
 $("safe").value="2";$("confirm").onclick();
 assert.equal($("action").textContent,"FILL UP");assert.equal($("baseline").textContent,"WAIT");
 $("case").value="1";$("case").onchange();
 assert.equal($("action").textContent,"CHECK RANGE");assert.equal($("price").textContent,"189.5");
 $("safe").value="2";$("confirm").onclick();assert.equal($("action").textContent,"WAIT");
 $("add").onclick();assert.equal($("count").textContent,7);assert.equal($("action").textContent,"CHECK RANGE");
 $("add").onclick();assert.match($("notice").textContent,/Duplicate/);assert.equal($("count").textContent,7);
 $("remove").onclick();assert.equal($("count").textContent,6);
 $("profile").value="New driver";$("profile").onchange();assert.equal($("count").textContent,0);
 $("safe").value="0";$("confirm").onclick();assert.equal($("action").textContent,"FILL UP");assert.equal($("score").textContent,"—");
});
