// Capture the existing database immediately before migration, with the API stopped.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {existsSync,copyFileSync,writeFileSync} from 'node:fs'
const running=execFileSync('docker',['inspect','codex-api-1','--format','{{.State.Running}}'],{encoding:'utf8'}).trim()
assert.equal(running,'false','Stop only the project API before freezing the migration snapshot')
const sql=query=>execFileSync('docker',['exec','codex-postgres-1','psql','-U','resqnet','-d','resqnet','-At','-v','ON_ERROR_STOP=1','-c',query],{encoding:'utf8'}).trim()
const path='artifacts/pre-migration-records.json'
if(existsSync(path)&&!existsSync('artifacts/initial-records.json'))copyFileSync(path,'artifacts/initial-records.json')
writeFileSync(path,sql("SELECT json_build_object('hospital',(SELECT json_agg(json_build_object('id',id,'city',city,'code',code,'name',name,'icu_beds',icu_beds)) FROM hospital),'ambulance',(SELECT json_agg(json_build_object('id',id,'city',city,'unit',unit_number)) FROM ambulance),'incident',(SELECT json_agg(json_build_object('id',id,'status',status)) FROM incident),'app_user',(SELECT json_agg(json_build_object('id',id,'username',username,'role',role)) FROM app_user),'incident_report',(SELECT json_agg(json_build_object('id',id)) FROM incident_report))"))
writeFileSync('artifacts/pre-migration-account-digests.json',sql("SELECT json_agg(json_build_object('id',id,'digest',md5(password_hash))) FROM app_user"))
console.log('Frozen pre-migration snapshot saved; no database records changed')
