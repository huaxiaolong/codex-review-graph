import assert from 'node:assert/strict';
import {analyze,exportsFor} from '../src/vendor/analyze-core.mjs';
const files=['AppDatabase.swift','MockRepositories.swift','Service.swift','Tests.swift','Comment.swift','Interpolation.swift','Types.swift','Global.swift','GlobalCaller.swift'];
const contents=new Map([
 ['AppDatabase.swift','public enum AppDatabase { public static let seriesId = "series.id"; public enum KeyPath {} }'],
 ['MockRepositories.swift','final class MockRepository { private func seriesId(for record: Int) -> Int { record } }'],
 ['Service.swift','struct Service { let db = AppDatabase.seriesId }'],
 ['Tests.swift','func testDatabase() { _ = AppDatabase.seriesId }'],
 ['Comment.swift','// AppDatabase\n/* enum Fake {} AppDatabase */\nlet example = #"AppDatabase"#\nlet multi = """\nAppDatabase\n"""'],
 ['Interpolation.swift',String.raw`let label = "database: \(AppDatabase.seriesId)"`],
 ['Types.swift','private enum Hidden {}\nfileprivate struct LocalOnly {}\nprotocol Storage {}\nactor Store {}\ntypealias Database = AppDatabase\nstruct Wrapper { struct Nested {}\nfunc member() {} }'],
 ['Global.swift','func globalOperation() {}'],
 ['GlobalCaller.swift','func call() { globalOperation() }'],
]);
const g=analyze({root:'/fixture',files,changed:files,contents});
const edges=g.edges.map(e=>[e.from,e.to]);
assert.ok(edges.some(([from,to])=>from==='Service.swift'&&to==='AppDatabase.swift'));
assert.ok(edges.some(([from,to])=>from==='Tests.swift'&&to==='AppDatabase.swift'));
assert.ok(edges.some(([from,to])=>from==='Interpolation.swift'&&to==='AppDatabase.swift'));
assert.ok(edges.some(([from,to])=>from==='GlobalCaller.swift'&&to==='Global.swift'));
assert.ok(!edges.some(([from])=>from==='AppDatabase.swift'),'member name seriesId must not create a reverse edge');
assert.ok(!edges.some(([from])=>from==='Comment.swift'),'comments and string examples are not references');
assert.deepEqual(exportsFor('Types.swift',contents.get('Types.swift')).map(s=>s.name),['Storage','Store','Database','Wrapper']);
assert.deepEqual(exportsFor('MockRepositories.swift',contents.get('MockRepositories.swift')).map(s=>s.name),['MockRepository']);
assert.deepEqual(exportsFor('AppDatabase.swift',contents.get('AppDatabase.swift')).map(s=>s.name),['AppDatabase']);
assert.deepEqual(exportsFor('sample.js','export function caller() {}').map(s=>s.name),['caller']);
console.log('PASS Swift reference direction, top-level types/functions, private/member exclusion, comments/raw/multiline strings and interpolation');
