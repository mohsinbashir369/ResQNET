import {test} from 'node:test'
import assert from 'node:assert/strict'
import {coordinates,isGpsFresh,durationLabel,distanceKm,roadSectionBetween} from '../src/utils/geo.js'
test('Coordinates reject empty, out-of-range and nonnumeric input',()=>{for(const pair of [['','77'],['91','77'],['12','181'],['NaN','77']])assert.equal(coordinates(...pair),null);assert.deepEqual(coordinates('12.9','77.6'),[12.9,77.6])})
test('GPS excludes stale and future timestamps',()=>{const now=Date.now();assert.ok(isGpsFresh({locationUpdatedAt:new Date(now-1000).toISOString()},now));assert.equal(isGpsFresh({locationUpdatedAt:new Date(now-21000).toISOString()},now),false);assert.equal(isGpsFresh({locationUpdatedAt:new Date(now+1000).toISOString()},now),false)})
test('Unmeasured durations are not fabricated',()=>{assert.equal(durationLabel(null),'Not available');assert.equal(durationLabel(61),'1 min 01 sec')})
test('Distance is symmetric and zero for identical coordinates',()=>{assert.equal(distanceKm([12,77],[12,77]),0);assert.equal(distanceKm([12,77],[13,78]),distanceKm([13,78],[12,77]))})

test('Telemetry animation preserves the road corner even if both fixes are nearest the same vertex',()=>{assert.deepEqual(roadSectionBetween([[0,0],[0,1],[1,1]],[0,.9],[.1,1]),[[0,.9],[0,1],[.1,1]])})
test('Telemetry animation on one road segment does not visit unrelated vertices',()=>{assert.deepEqual(roadSectionBetween([[0,0],[0,1],[1,1]],[0,.1],[0,.2]),[[0,.1],[0,.2]])})
