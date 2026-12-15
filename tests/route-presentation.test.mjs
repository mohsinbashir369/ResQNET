import {test} from 'node:test'
import assert from 'node:assert/strict'
import {routeLegState} from '../src/utils/routePresentation.js'
test('Assigned and accepted cases show both planned legs even without fresh GPS',()=>{for(const status of ['ASSIGNED','ACCEPTED','DISPATCHED'])for(const leg of ['outbound','hospital'])assert.equal(routeLegState(status,leg,false),'planned')})
test('En-route cases activate only the red approach leg',()=>{assert.equal(routeLegState('EN_ROUTE','outbound'),'active');assert.equal(routeLegState('EN_ROUTE','hospital'),'planned')})
test('Transport classifies the approach as completed and the hospital leg as active',()=>{assert.equal(routeLegState('TRANSPORTING','hospital'),'active');assert.equal(routeLegState('TRANSPORTING','outbound'),'completed')})
test('Stale GPS leaves planned road geometry visible rather than inventing live movement',()=>{assert.equal(routeLegState('EN_ROUTE','outbound',false),'planned');assert.equal(routeLegState('TRANSPORTING','hospital',false),'planned')})
test('Terminal and suspended assignments have no route layers',()=>{for(const status of ['COMPLETED','CANCELLED','HANDOVER_COMPLETED','REASSIGNMENT_REQUIRED','REJECTED'])for(const leg of ['outbound','hospital'])assert.equal(routeLegState(status,leg),'hidden')})
test('Confirmed arrivals classify completed legs for the renderer to hide',()=>{assert.equal(routeLegState('ARRIVED_AT_SCENE','outbound'),'completed');assert.equal(routeLegState('ARRIVED_AT_SCENE','hospital'),'planned');assert.equal(routeLegState('ARRIVED_AT_HOSPITAL','hospital'),'completed')})
