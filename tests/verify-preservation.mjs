// Read-only verification of the application database immediately after migration.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
const sql=query=>execFileSync('docker',['exec','codex-postgres-1','psql','-U','resqnet','-d','resqnet','-At','-v','ON_ERROR_STOP=1','-c',query],{encoding:'utf8'}).trim()
assert.ok(Number(sql("SELECT max(version::integer) FROM flyway_schema_history WHERE success AND version IS NOT NULL"))>=9,'Upgrade migrations have not been applied')
const before=JSON.parse(readFileSync('artifacts/pre-migration-records.json','utf8'))
const selections={hospital:"json_build_object('id',id,'city',city,'code',code,'name',name,'icu_beds',icu_beds)",ambulance:"json_build_object('id',id,'city',city,'unit',unit_number)",incident:"json_build_object('id',id,'status',status)",app_user:"json_build_object('id',id,'username',username,'role',role)",incident_report:"json_build_object('id',id)"}
const originalCounts={},afterCounts={}
for(const [table,selection] of Object.entries(selections)){
 const after=JSON.parse(sql(`SELECT coalesce(json_agg(${selection}),'[]'::json) FROM ${table}`)),byId=new Map(after.map(row=>[String(row.id),row]))
 for(const row of before[table]||[])assert.deepEqual(byId.get(String(row.id)),row,`Original ${table} record changed or missing: ${row.id}`)
 originalCounts[table]=before[table]?.length||0;afterCounts[table]=after.length
}
const digests=JSON.parse(readFileSync('artifacts/pre-migration-account-digests.json','utf8'))
const current=JSON.parse(sql("SELECT json_agg(json_build_object('id',id,'digest',md5(password_hash))) FROM app_user"))
for(const account of digests)assert.equal(current.find(row=>row.id===account.id)?.digest,account.digest,'An original password was changed')
assert.equal(sql('SELECT count(*) FROM hospital WHERE icu_beds<0 OR reserved_icu<0 OR occupied_icu<0 OR icu_capacity<>icu_beds+reserved_icu+occupied_icu OR general_capacity<>general_available+general_reserved+general_occupied'),'0')
writeFileSync('artifacts/database-preservation.json',JSON.stringify({timestamp:new Date().toISOString(),status:'PASS',originalCounts,afterCounts,originalPasswordsPreserved:true,capacityBalancesValid:true},null,2))
console.log('PASS: all original records and password digests preserved; capacity ledgers balanced',originalCounts)
