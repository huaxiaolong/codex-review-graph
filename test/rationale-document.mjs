import assert from 'node:assert/strict';
import { indexRationales, validateRationales } from '../src/rationale-document.mjs';

const patches = {
  'cart.ts': {text:'@@ -1,4 +1,4 @@\n-old guard\n+new guard\n context\n-old price\n+new price\n end\n'},
  'removed.ts': {text:'@@ -1 +0,0 @@\n-dead code\n'},
};
const reason = {
  id:'guard', title:'Reject invalid carts', problem:'Invalid carts were stored.',
  choice:'Validate before storing.', provenance:'recorded',
  evidence:{label:'Accepted review', excerpt:'Reject invalid carts before storing.'},
  refs:[{label:'Guard',path:'cart.ts',side:'new',line:1}],
};
const document = validateRationales({decisions:[reason]}, {patches});
const {cards,entries} = indexRationales(document,patches);
assert.equal(cards.length,3);
assert.deepEqual(entries.get('cart.ts').map(entry=>[entry.line,entry.side,Boolean(entry.card.decision)]),
  [[1,'new',true],[3,'new',false]],'the replacement old line must not get a redundant unexplained marker');
assert.deepEqual(entries.get('removed.ts').map(entry=>[entry.line,entry.side]),[[1,'old']]);
const oldOnly = {...reason,refs:[{label:'Removed branch',path:'removed.ts',side:'old',line:1}]};
assert.doesNotThrow(()=>validateRationales({decisions:[oldOnly]},{patches}));
for (const ref of [{...reason.refs[0],path:'other'}, {...reason.refs[0],line:2},
  {...reason.refs[0],endLine:12}, {...reason.refs[0],endLine:0}]) {
  assert.throws(()=>validateRationales({decisions:[{...reason,refs:[ref]}]},{patches}));
}
assert.throws(()=>validateRationales({decisions:[{...reason,evidence:undefined}]},{patches}));
assert.throws(()=>validateRationales({decisions:[reason,reason]},{patches}));
assert.throws(()=>validateRationales({decisions:[{...reason,refs:[reason.refs[0],reason.refs[0]]}]},{patches}));
assert.equal(indexRationales(validateRationales({decisions:[]},{patches}),patches).cards.length,2);
console.log('PASS change rationales validate snapshot anchors, preserve deletions, and identify unexplained blocks');
