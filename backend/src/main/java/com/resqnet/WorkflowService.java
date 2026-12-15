package com.resqnet;

import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

@Service
class WorkflowService {
 private final JdbcTemplate db;private final ResourceAccess access;private final RoadRoutingService routing;
 WorkflowService(JdbcTemplate db,ResourceAccess access,RoadRoutingService routing){this.db=db;this.access=access;this.routing=routing;}
 void initialize(UUID id,String city,int unit,String hospital){
  db.update("update incident set status='ASSIGNED' where id=?",id);
  db.update("insert into hospital_reservation(incident_id,city,hospital_code,status) values(?,?,?,'ACCEPTED')",id,city,hospital);
  db.update("update hospital_reservation set bed_type=(select case when requires_icu then 'ICU' else 'GENERAL' end from incident where id=?) where incident_id=? and status='ACCEPTED'",id,id);
  record(id,null,"REPORTED","Emergency intake received");
  record(id,"REPORTED","ASSIGNED","Ambulance allocated; eligible hospital capacity reserved and automatically confirmed");
 }
 void record(UUID id,String from,String to,String reason){
  db.update("insert into incident_history(incident_id,from_status,to_status,actor,reason) values(?,?,?,?,?)",id,from,to,access.actor(),reason);
  var row=db.queryForMap("select city,ambulance_unit,hospital_code from incident where id=?",id);
  event(to,row.get("city").toString(),id,"Incident "+to.replace('_',' '));
 }
 void event(String kind,String city,UUID incident,String message){
  db.update("insert into event_outbox(id,event_type,city,incident_id) values(?,?,?,?)",UUID.randomUUID(),kind,city,incident);
  // No patient notes, tracker tokens, or credentials are copied into notifications.
  if(incident==null&&kind.equals("REPORTED")){
   db.update("insert into notification(id,user_id,kind,message) select gen_random_uuid(),id,?,? from app_user where enabled and role in ('DISPATCHER','SYSTEM_ADMIN')",kind,message);
   return;
  }
  db.update("insert into notification(id,user_id,incident_id,kind,message) select gen_random_uuid(),u.id,?,?,? from app_user u join (select id from app_user where role in ('DISPATCHER','SYSTEM_ADMIN') union select s.user_id from user_resource s left join incident i on i.id=? and i.city=s.city where s.city=? and (?::uuid is null or s.hospital_code=i.hospital_code or s.ambulance_unit=i.ambulance_unit)) recipients on recipients.id=u.id where u.enabled",incident,kind,message,incident,city,incident);
 }
 private boolean icu(UUID id){return Boolean.TRUE.equals(db.queryForObject("select requires_icu from incident where id=?",Boolean.class,id));}
 private void moveCapacity(UUID id,String city,String hospital,String action){
  boolean icu=icu(id);String available=icu?"icu_beds":"general_available",reserved=icu?"reserved_icu":"general_reserved",occupied=icu?"occupied_icu":"general_occupied";
  String update=switch(action){case "release"->reserved+"="+reserved+"-1,"+available+"="+available+"+1";case "admit"->reserved+"="+reserved+"-1,"+occupied+"="+occupied+"+1";case "discharge"->occupied+"="+occupied+"-1,"+available+"="+available+"+1";default->throw new IllegalArgumentException("Unknown capacity action");};
  db.update("update hospital set "+update+" where city=? and code=?",city,hospital);
 }
 @Transactional
 void transition(UUID id,String next,String reason){
  transitionValidated(id,next,reason,false);
 }
 /** Scheduler-only entry point. The locked vehicle must still be a DEMO unit. */
 @Transactional
 public void demoTransition(UUID id,String next){
  if(!Set.of("ACCEPTED","EN_ROUTE","ARRIVED_AT_SCENE","ARRIVED_AT_HOSPITAL").contains(next))throw new IllegalArgumentException("Not an automatic demo transition");
  transitionValidated(id,next,"Demo road simulation reached workflow checkpoint",true);
 }
 @org.springframework.beans.factory.annotation.Value("${resqnet.auth.local-demo:false}") private boolean localDemo;
 /** Explicit operator confirmation, restricted to the local academic simulator. */
 @Transactional
 public void confirmDemo(UUID id,String action){
  access.dispatch();
  if(!localDemo)throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Demo controls are disabled");
  String state=db.queryForObject("select status from incident where id=? for update",String.class,id);
  String next=switch(action){
   case "START" -> "ACCEPTED";
   case "PICKUP" -> "TRANSPORTING";
   case "COMPLETE" -> "HANDOVER_COMPLETED";
   default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Unknown demo confirmation");
  };
  if(action.equals("COMPLETE")&&state.equals("HANDOVER_COMPLETED"))next="COMPLETED";
  transitionValidated(id,next,"Operator explicitly confirmed DEMO "+action,true);
  if(next.equals("HANDOVER_COMPLETED"))transitionValidated(id,"COMPLETED","Operator confirmed DEMO handover and completion",true);
 }
 private void transitionValidated(UUID id,String next,String reason,boolean simulation){
  var rows=db.queryForList("select * from incident where id=? for update",id);
  if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Incident not found");
  var row=rows.get(0);String city=row.get("city").toString(),hospital=row.get("hospital_code").toString(),from=row.get("status").toString();int unit=((Number)row.get("ambulance_unit")).intValue();
  if(!IncidentLifecycle.permits(from,next))throw new ResponseStatusException(HttpStatus.CONFLICT,"Invalid transition: "+from+" to "+next);
  if(simulation){
   var vehicle=db.queryForMap("select gps_source,status from ambulance where city=? and unit_number=? for update",city,unit);
   if(!"DEMO".equals(vehicle.get("gps_source"))||!"DISPATCHED".equals(vehicle.get("status")))throw new ResponseStatusException(HttpStatus.CONFLICT,"Vehicle is no longer in demo dispatch mode");
  }
  else if(next.equals("CANCELLED"))access.dispatch();
  else if(next.equals("HANDOVER_COMPLETED"))access.hospital(city,hospital);
  else access.unit(city,unit);
  if(next.equals("TRANSPORTING"))confirmReservedCapacity(id);
  if(next.equals("TRANSPORTING")&&db.queryForObject("select count(*) from hospital_reservation where incident_id=? and status='ACCEPTED'",Integer.class,id)!=1)
   throw new ResponseStatusException(HttpStatus.CONFLICT,"Receiving hospital must accept before transport starts");
  if(next.equals("ARRIVED_AT_HOSPITAL")){
   int changed=db.update("update hospital_reservation set status='OCCUPIED',updated_at=now() where incident_id=? and status='ACCEPTED'",id);
   if(changed!=1)throw new ResponseStatusException(HttpStatus.CONFLICT,"Accepted reservation required for admission");
   moveCapacity(id,city,hospital,"admit");
  }
  if(next.equals("REJECTED")&&(reason==null||reason.isBlank()))throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"A rejection reason is required");
  if(next.equals("CANCELLED")||next.equals("REJECTED"))release(id,city,hospital);
  db.update("update incident set status=?,updated_at=now() where id=?",next,id);
  if(next.equals("ARRIVED_AT_SCENE"))db.update("update incident set response_seconds=extract(epoch from (now()-created_at)) where id=?",id);
  if(next.equals("COMPLETED")||next.equals("CANCELLED")||next.equals("REJECTED"))db.update("update ambulance set status=case when gps_source='DEMO' then 'RETURNING' else 'AVAILABLE' end,updated_at=now() where city=? and unit_number=?",city,unit);
  record(id,from,next,reason);
 }
 // The allocation engine already atomically reserved an eligible bed. No second manual approval is required.
 private void confirmReservedCapacity(UUID id){
  var row=db.queryForMap("select i.city,i.hospital_code,i.requires_icu,i.required_specialty from incident i where i.id=?",id);
  var hospital=db.queryForMap("select * from hospital where city=? and code=? for update",row.get("city"),row.get("hospital_code"));
  String specialty=Objects.toString(row.get("required_specialty"),"general");
  boolean ready=Boolean.TRUE.equals(hospital.get("accepting")) && (specialty.equals("general")||Boolean.TRUE.equals(hospital.get(specialty)));
  String reserved=Boolean.TRUE.equals(row.get("requires_icu"))?"reserved_icu":"general_reserved";
  if(!ready||((Number)hospital.get(reserved)).intValue()<1)throw new ResponseStatusException(HttpStatus.CONFLICT,"Receiving hospital resources changed; reassign to an eligible hospital before transport");
  if(db.update("update hospital_reservation set status='ACCEPTED',updated_at=now() where incident_id=? and status='PENDING'",id)==1)
   record(id,null,"HOSPITAL_ACCEPTED","Existing reserved capacity automatically confirmed before transport");
 }
 void release(UUID id,String city,String hospital){
  int changed=db.update("update hospital_reservation set status='RELEASED',updated_at=now() where incident_id=? and status in ('PENDING','ACCEPTED')",id);
  if(changed==1)moveCapacity(id,city,hospital,"release");
 }
 @Transactional
 void decision(UUID id,boolean accept,String reason){
  var rows=db.queryForList("select * from incident where id=? for update",id);
  if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Incident not found");
  var row=rows.get(0);String city=row.get("city").toString(),hospital=row.get("hospital_code").toString();
  access.hospital(city,hospital);
  if(accept){
   if(db.queryForObject("select count(*) from hospital_reservation where incident_id=? and status='ACCEPTED'",Integer.class,id)==1)return;
   if(db.update("update hospital_reservation set status='ACCEPTED',updated_at=now() where incident_id=? and status='PENDING'",id)!=1)throw new ResponseStatusException(HttpStatus.CONFLICT,"No pending hospital reservation");
   record(id,row.get("status").toString(),"HOSPITAL_ACCEPTED",reason);
  }else{
   if(reason==null||reason.isBlank())throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"A rejection reason is required");
   int changed=db.update("update hospital_reservation set status='REJECTED',reason=?,updated_at=now() where incident_id=? and status in ('PENDING','ACCEPTED')",reason,id);
   if(changed!=1)throw new ResponseStatusException(HttpStatus.CONFLICT,"No unused reservation can be rejected");
   moveCapacity(id,city,hospital,"release");
   db.update("update incident set status='REASSIGNMENT_REQUIRED',updated_at=now() where id=?",id);
   record(id,row.get("status").toString(),"REASSIGNMENT_REQUIRED",reason);
  }
 }
 @Transactional
 void reassign(UUID id){
  access.dispatch();var rows=db.queryForList("select * from incident where id=? for update",id);
  if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Incident not found");
  var row=rows.get(0);if(!Set.of("REASSIGNMENT_REQUIRED","REJECTED").contains(row.get("status")))throw new ResponseStatusException(HttpStatus.CONFLICT,"Hospital reassignment is not required");
  String city=row.get("city").toString();
  String resume="ASSIGNED";
  if(row.get("status").equals("REASSIGNMENT_REQUIRED")){var previous=db.queryForList("select from_status from incident_history where incident_id=? and to_status='REASSIGNMENT_REQUIRED' order by created_at desc,id desc limit 1",id);if(!previous.isEmpty()){String prior=String.valueOf(previous.get(0).get("from_status"));if(Set.of("ACCEPTED","EN_ROUTE","ARRIVED_AT_SCENE","TRANSPORTING").contains(prior))resume=prior;}}
  if(row.get("status").equals("REJECTED")){
   int previous=((Number)row.get("ambulance_unit")).intValue();
   var units=db.query("select unit_number,latitude,longitude from ambulance where city=? and unit_number<>? and status='AVAILABLE' and location_updated_at>=now()-interval '20 seconds' and (?=false or advanced_support=true) order by power(latitude-?,2)+power(longitude-?,2)",(r,n)->new Object[]{r.getInt(1),r.getDouble(2),r.getDouble(3)},city,previous,row.get("advanced_support"),row.get("latitude"),row.get("longitude"));
   if(units.isEmpty())throw new ResponseStatusException(HttpStatus.CONFLICT,"No other available vehicle has fresh GPS");
   var times=routing.ambulanceTravelTimes(units,((Number)row.get("latitude")).doubleValue(),((Number)row.get("longitude")).doubleValue());
   int selectedUnit=0;if(times.size()==units.size()&&times.stream().anyMatch(Double::isFinite)){double best=Double.POSITIVE_INFINITY;for(int i=0;i<times.size();i++)if(times.get(i)<best){best=times.get(i);selectedUnit=i;}}
   int unit=(int)units.get(selectedUnit)[0];
   if(db.update("update ambulance set status='DISPATCHED' where city=? and unit_number=? and status='AVAILABLE'",city,unit)!=1)throw new ResponseStatusException(HttpStatus.CONFLICT,"Recommended vehicle is no longer available; retry");
   db.update("update incident set ambulance_unit=? where id=?",unit,id);
  }
  String type=row.get("type").toString().toLowerCase(Locale.ROOT);
  String specialty=type.contains("cardiac")?"cardiac":type.contains("stroke")?"stroke":type.contains("burn")?"burns":type.contains("trauma")||type.contains("collision")?"trauma":type.contains("obstetric")?"obstetric":null;
  if(row.get("required_specialty")!=null)specialty=row.get("required_specialty").equals("general")?null:row.get("required_specialty").toString();
  String available=icu(id)?"icu_beds":"general_available",reserved=icu(id)?"reserved_icu":"general_reserved";
  var candidates=db.queryForList("select code,latitude,longitude from hospital where city=? and "+available+">0 and accepting=true "+(specialty==null?"":" and "+specialty+"=true ")+" and code not in(select hospital_code from hospital_reservation where incident_id=? and status='REJECTED') order by power(latitude-?,2)+power(longitude-?,2) for update",city,id,row.get("latitude"),row.get("longitude"));
  if(candidates.isEmpty())throw new ResponseStatusException(HttpStatus.CONFLICT,"No alternative eligible hospital; operator intervention required");
  var routeCandidates=candidates.stream().map(h->new Object[]{h.get("code"),((Number)h.get("latitude")).doubleValue(),((Number)h.get("longitude")).doubleValue()}).toList();
  var times=routing.travelTimesToCandidates(((Number)row.get("latitude")).doubleValue(),((Number)row.get("longitude")).doubleValue(),routeCandidates);
  int selected=0;if(times.size()==candidates.size()&&times.stream().anyMatch(Double::isFinite)){double best=Double.POSITIVE_INFINITY;for(int i=0;i<times.size();i++)if(times.get(i)<best){best=times.get(i);selected=i;}}
  String hospital=candidates.get(selected).get("code").toString();
  db.update("update hospital set "+available+"="+available+"-1,"+reserved+"="+reserved+"+1 where city=? and code=?",city,hospital);
  db.update("insert into hospital_reservation(incident_id,city,hospital_code,status) values(?,?,?,'ACCEPTED')",id,city,hospital);
  db.update("update hospital_reservation set bed_type=? where incident_id=? and status='ACCEPTED'",icu(id)?"ICU":"GENERAL",id);
  db.update("update incident set hospital_code=?,status=?,updated_at=now() where id=?",hospital,resume,id);
  record(id,row.get("status").toString(),resume,"Alternative eligible receiving hospital selected; reserved capacity automatically confirmed");
 }
 /** Explicit non-clinical reset: retained audit/history, balanced resources, DEMO units only. */
 @Transactional
 public Map<String,Object> clearDemo(String city){
  access.dispatch();
  if(!localDemo)throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Demo reset is disabled");
  if(!ZoneSeeder.CENTERS.containsKey(city))throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Unknown zone");
  // Match allocation lock order: pending report, then incident/vehicle, then hospital.
  var reports=db.queryForList("select id from incident_report where city=? and incident_id is null and cancelled_at is null order by id for update",city);
  var cases=db.queryForList("select i.id,i.status,i.ambulance_unit,i.hospital_code from incident i join ambulance a on a.city=i.city and a.unit_number=i.ambulance_unit where i.city=? and i.status not in ('COMPLETED','CANCELLED') and a.gps_source='DEMO' order by i.id for update of i,a",city);
  List<String> ids=new ArrayList<>();
  for(var row:cases){
   UUID id=(UUID)row.get("id");String hospital=row.get("hospital_code").toString();
   db.queryForMap("select id from hospital where city=? and code=? for update",city,hospital);
   release(id,city,hospital);
   if(db.update("update hospital_reservation set status='DISCHARGED',updated_at=now(),reason='DEMO reset: simulated occupancy released' where incident_id=? and status='OCCUPIED'",id)==1)moveCapacity(id,city,hospital,"discharge");
   db.update("update incident set status='CANCELLED',updated_at=now() where id=?",id);
   db.update("update ambulance set status='AVAILABLE',updated_at=now() where city=? and unit_number=? and gps_source='DEMO'",city,row.get("ambulance_unit"));
   record(id,row.get("status").toString(),"CANCELLED","Dispatcher cleared current DEMO incidents for a fresh demonstration; history retained");
   ids.add(id.toString());
  }
  for(var report:reports)db.update("update incident_report set cancelled_at=now() where id=?",report.get("id"));
  event("DEMO_RESET",city,null,"Dispatcher cleared demo cases; historical records retained");
  int remaining=db.queryForObject("select count(*) from incident where city=? and status not in ('COMPLETED','CANCELLED')",Integer.class,city);
  return Map.of("incidentIds",ids,"clearedIncidents",ids.size(),"clearedReports",reports.size(),"remainingIncidents",remaining);
 }
 @Transactional
 void discharge(UUID id){
  var row=db.queryForMap("select city,hospital_code,status from incident where id=? for update",id);
  String city=row.get("city").toString(),hospital=row.get("hospital_code").toString();access.hospital(city,hospital);
  if(!row.get("status").equals("COMPLETED"))throw new ResponseStatusException(HttpStatus.CONFLICT,"Complete handover before discharge");
  if(db.update("update hospital_reservation set status='DISCHARGED',updated_at=now() where incident_id=? and status='OCCUPIED'",id)!=1)throw new ResponseStatusException(HttpStatus.CONFLICT,"No occupied reservation");
  moveCapacity(id,city,hospital,"discharge");
  record(id,"COMPLETED","DISCHARGED","Operator confirmed discharge");
 }
}
