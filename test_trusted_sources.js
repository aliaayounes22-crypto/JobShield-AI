// Offline tests for presentation-only references and decision explanations.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
class Node {
  constructor(tag) {
    this.tag = tag; this.value = ''; this.children = []; this.listeners = {};
    this.classList = {add(){},remove(){},toggle(){}};
  }
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  addEventListener(event,cb){this.listeners[event]=cb;}
}
const nodes=new Map();
const document={getElementById(id){if(!nodes.has(id))nodes.set(id,new Node(id));return nodes.get(id);},
  createElement(tag){return new Node(tag);},querySelectorAll(){return [];}};
let copied;
const context=vm.createContext({document,navigator:{clipboard:{async writeText(value){copied=value;}}},setTimeout(){}});
vm.runInContext(fs.readFileSync(path.join(__dirname,'web/app.js'),'utf8'),context);
const categories=['upfront_fee','credential_request','payment_to_receive_salary','unsafe_download','disable_security','unrealistic_pay','no_interview','missing_employer','restricted_channel','missing_details'];
const evaluate=src=>vm.runInContext(src,context);
assert.deepEqual(Array.from(evaluate('Object.keys(categoryGuidance)')),categories);
for(const category of categories){
  const g=evaluate('guidanceFor('+JSON.stringify(category)+')');
  assert.ok(g.sources.length);
  g.sources.forEach(source=>{
    const u=new URL(source.url);
    assert.equal(u.protocol,'https:');
    assert.ok(['www.ilo.org','consumer.ftc.gov'].includes(u.hostname));
  });
}
assert.equal(evaluate("guidanceFor('constructor')"),null);
assert.equal(evaluate("guidanceFor('__proto__')"),null);
const report={risk:'high',indicators:[{category:'upfront_fee',evidence:'Pay a fee <script>',explanation:'Fee request'}],verification_status:'not_verified',next_steps:['Do not pay'],limitations:'Not verified'};
context.testReport=report;
evaluate('renderReport(testReport)');
const flatten=node=>[node,...node.children.flatMap(flatten)];
const rendered=flatten(nodes.get('report-content'));
assert.ok(rendered.some(n=>n.textContent==='Trusted guidance'));
assert.ok(rendered.some(n=>n.textContent==='Pay a fee <script>'));
assert.ok(rendered.some(n=>n.textContent?.includes('at least one detected indicator has high severity')));
const links=rendered.filter(n=>n.tag==='a');
assert.equal(links.length,2);
links.forEach(n=>{assert.equal(n.target,'_blank');assert.equal(n.rel,'noopener noreferrer');});
assert.equal(report.indicators[0].guidance,undefined);
const low=evaluate("reportWithSources({risk:'low',indicators:[]})");
assert.ok(low.decision_basis.includes('not a safety guarantee'));
assert.equal(low.general_guidance.length,1);
async function checkCopy(){
  await nodes.get('copy-report').listeners.click();
  const output=JSON.parse(copied);
  assert.equal(output.risk,'high');
  assert.equal(output.verification_status,'not_verified');
  assert.equal(output.indicators[0].guidance.sources.length,2);
  assert.ok(output.reference_scope.includes('not live employer verification'));
  console.log('Trusted sources tests passed: all 10 categories, approved HTTPS links, rendered references, escaping via textContent, decision basis, low-risk caution, copied report.');
}
checkCopy().catch(e=>{console.error(e);process.exitCode=1;});
