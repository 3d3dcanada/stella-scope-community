import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diffMesh,meshRgb,offPeriods,offWords,realOff,driverAlerts,driverWords} from '../web/next-pages.js';

test('diffMesh compares two meshes over the area both cover',()=>{
 const a={grid:[[0,0],[0,0]],min:[0,0],max:[10,10],rows:2,cols:2,ts:1},b={grid:[[0.1,0.1],[0.2,0.2]],min:[5,0],max:[15,10],rows:2,cols:2,ts:2};
 const d=diffMesh(a,b);assert.deepEqual(d.min,[5,0]);assert.deepEqual(d.max,[10,10]);assert.ok(d.diff);
 assert.ok(Math.abs(d.grid[0][0]-0.1)<1e-9&&Math.abs(d.grid.at(-1)[0]-0.2)<1e-9,'newer minus older, front row first');
 assert.ok(Math.abs(d.range_mm-0.1)<1e-9);
 assert.match(diffMesh(a,{...b,min:[20,20],max:[30,30]}).error,/do not cover/);
 assert.match(diffMesh(a,{...b,grid:null}).error,/without its grid/);});
test('meshRgb: low blue, level green, high red, clamped',()=>{
 assert.deepEqual(meshRgb(0),[24,227,107]);assert.deepEqual(meshRgb(-1),[47,107,255]);assert.deepEqual(meshRgb(1),[255,45,72]);assert.deepEqual(meshRgb(9),meshRgb(1));});
// an outage runs from the offline row to the connection row after it; one still open has no end yet.
test('offPeriods: offline to the next connection, one period however many offline rows',()=>{
 const ev=[{kind:'connection',ts:0},{kind:'printer_offline',ts:100,message:'a'},{kind:'printer_offline',ts:400,message:'b'},{kind:'connection',ts:3700},{kind:'printer_offline',ts:5000}];
 const p=offPeriods(ev);assert.equal(p.length,2);assert.deepEqual([p[0].ts,p[0].end],[100,3700],'a night off is the whole night, not its first row');assert.equal(p[1].end,null,'still off');
 assert.deepEqual(offPeriods([{kind:'connection',ts:1}]),[]);});
test('offWords: the client\'s error becomes plain words, a login only on a real 401 or 403',()=>{
 const off='Printer not answering. cannot reach Moonraker at http://127.0.0.1:7125: io: Connection refused (os error 111); is the printer on, and is this host allowed by Moonraker? For 401/403, set STELLA_MOONRAKER_API_KEY';
 assert.match(offWords(off),/stopped answering\. Check that it is on/);assert.doesNotMatch(offWords(off),/Moonraker|STELLA_|os error/);
 assert.match(offWords(off.replace('io: Connection refused (os error 111)','http status: 401')),/asks for a login/);
 assert.match(offWords('Printer not answering. Moonraker returned HTTP 503 Service Unavailable'),/Klipper on it is not ready/);});
test('offPeriods: an old recording\'s offline row with no error (written at every start ) is a connection row',()=>{
 const start={kind:'printer_offline',ts:10,message:'Stella Scope is recording this printer. It cannot read Klipper\'s own log from this computer.'};
 assert.equal(realOff(start),false);assert.equal(realOff({kind:'printer_offline',message:'Printer not answering. x'}),true);
 assert.deepEqual(offPeriods([start,{kind:'connection',ts:12}]),[],'no 2 s outage at a start');
 const p=offPeriods([{kind:'printer_offline',ts:100,message:'Printer not answering. x'},{...start,ts:200}]);assert.deepEqual([p.length,p[0].end],[1,200],'and it closes a real one');});
// Stella's replay read 299 motor warnings, each an open-load note the recorder calls usually harmless
test('driverAlerts: warnings are driver_warning rows; open-load notes are only counted',()=>{
 const note={kind:'driver_status',ts:1,message:'Motor driver open-load flag only (usually harmless at standstill or slow moves): [{"flags":["ola","olb"],"motor":"stepper_z3"}]'};
 const warn={kind:'driver_warning',ts:2,message:'Stella: stepper driver warning. Z back right (stepper_z3): short to ground. Check that motor and its connector.'};
 const d=driverAlerts([note,note,warn,{kind:'driver_status',ts:3,message:'Motor driver flags cleared'}]);
 assert.equal(d.quiet,2);assert.equal(d.warn.length,1);assert.match(d.warn[0].message,/^stepper driver warning\. Z back right/);
 assert.deepEqual(driverAlerts([note]).warn,[],'an open-load note alone is not a warning');});
test('driverWords: the open-load note says which motor and coil, not the JSON',()=>{
 const m='Motor driver open-load flag only (usually harmless at standstill or slow moves): [{"flags":[],"motor":"stepper_x"},{"flags":["olb"],"motor":"stepper_z"},{"flags":["ola","olb"],"motor":"stepper_z3"}]';
 assert.equal(driverWords(m),'Open load noted on stepper_z (coil B), stepper_z3 (coil A and coil B). Usually harmless while a motor stands still or moves slowly.');
 assert.equal(driverWords('Motor driver flags cleared'),'Motor driver flags cleared');assert.equal(driverWords('Motor driver open-load flag only: [broken'),'Motor driver open-load flag only: [broken');});
