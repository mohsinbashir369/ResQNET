package com.resqnet;
import org.springframework.web.bind.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
record DemoControlRequest(@NotBlank String action,Integer multiplier){}
record DecisionRequest(boolean accepted,@Size(max=500) String reason){}
record TransitionRequest(@NotBlank String status,@Size(max=500) String reason){}
record ScopedAccountRequest(@NotBlank @Size(max=80) String username,@NotBlank @Size(min=12,max=72) String password,@NotBlank String role,@NotBlank String city,String hospitalCode,Integer ambulanceUnit){}
@RestController
class CoordinationController {
 @org.springframework.beans.factory.annotation.Autowired private DemoSimulationService simulation;
 @GetMapping("/api/incidents/{id}/demo-route") Map<String,Object> demoRoute(@PathVariable UUID id){view(id);return simulation.routeSnapshot(id);}
 @GetMapping("/api/incidents/{id}/demo-control") Map<String,Object> demoSettings(@PathVariable UUID id){view(id);return simulation.settings(id);}
 @PostMapping("/api/incidents/{id}/demo-control") Map<String,Object> demoControl(@PathVariable UUID id,@Valid @RequestBody DemoControlRequest request){access.dispatch();return simulation.control(id,request.action(),request.multiplier());}
 @PostMapping("/api/zones/{city}/demo/clear") Map<String,Object> clearDemo(@PathVariable String city){
  access.dispatch();if(!simulation.enabled(city))throw new ResponseStatusException(HttpStatus.CONFLICT,"Start demo GPS before clearing demo cases");
  var result=workflow.clearDemo(city);
  @SuppressWarnings("unchecked") var ids=(List<String>)result.get("incidentIds");
  simulation.clearMovement(city,ids);return result;
 }
 private final JdbcTemplate db;private final WorkflowService workflow;private final ResourceAccess access;private final PasswordEncoder passwords;private final RoadRoutingService routing;
 CoordinationController(JdbcTemplate db,WorkflowService workflow,ResourceAccess access,PasswordEncoder passwords,RoadRoutingService routing){this.db=db;this.workflow=workflow;this.access=access;this.passwords=passwords;this.routing=routing;}
 @GetMapping("/api/reports/{id}/recommendations") Map<String,Object> recommendations(@PathVariable UUID id){
  access.dispatch();var reports=db.queryForList("select * from incident_report where id=?",id);if(reports.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Report not found");
  var report=reports.get(0);String city=report.get("city").toString(),type=report.get("type").toString().toLowerCase(Locale.ROOT);double lat=((Number)report.get("latitude")).doubleValue(),lon=((Number)report.get("longitude")).doubleValue();
  String specialty=type.contains("cardiac")?"cardiac":type.contains("stroke")?"stroke":type.contains("burn")||type.contains("fire")?"burns":type.contains("trauma")||type.contains("collision")||type.contains("injury")?"trauma":type.contains("obstetric")?"obstetric":null;
  if(report.get("required_specialty")!=null)specialty=report.get("required_specialty").equals("general")?null:report.get("required_specialty").toString();
  String available=Boolean.FALSE.equals(report.get("requires_icu"))?"general_available":"icu_beds";
  var hospitals=db.queryForList("select code,name,latitude,longitude,"+available+" as available_beds from hospital where city=? and accepting and "+available+">0"+(specialty==null?"":" and "+specialty+"=true"),city);
  var times=routing.travelTimesToCandidates(lat,lon,hospitals.stream().map(h->new Object[]{h.get("code"),((Number)h.get("latitude")).doubleValue(),((Number)h.get("longitude")).doubleValue()}).toList());
  boolean road=times.size()==hospitals.size()&&times.stream().anyMatch(Double::isFinite);List<Map<String,Object>> ranked=new ArrayList<>();
  for(int i=0;i<hospitals.size();i++){if(road&&!Double.isFinite(times.get(i)))continue;var h=new HashMap<>(hospitals.get(i));double distance=Math.hypot(((Number)h.get("latitude")).doubleValue()-lat,(((Number)h.get("longitude")).doubleValue()-lon)*Math.cos(Math.toRadians(lat)))*111.2;h.put("rankValue",road?times.get(i):distance);h.put("method",road?"OSRM road seconds":"Straight-line distance fallback (km)");ranked.add(h);}
  ranked.sort(Comparator.comparingDouble(h->((Number)h.get("rankValue")).doubleValue()));
  String bed=Boolean.FALSE.equals(report.get("requires_icu"))?"general bed":"ICU bed";return Map.of("hospitals",ranked,"requirement",specialty==null?"Available "+bed+" and receiving acceptance":specialty+" specialist and available "+bed,"confirmationRequired",true);
 }
 @GetMapping("/api/me/resources") Map<String,Object> resources(){return Map.of("role",access.role(),"username",access.actor(),"resources",access.resources());}
 @GetMapping("/api/zones/{city}/coordination") Map<String,Object> overview(@PathVariable String city){
  var cases=db.queryForList("select i.*,a.gps_source,r.status as reservation_status,r.reason as reservation_reason from incident i join ambulance a on a.city=i.city and a.unit_number=i.ambulance_unit left join hospital_reservation r on r.incident_id=i.id and r.status in ('PENDING','ACCEPTED','OCCUPIED','DISCHARGED') where i.city=? order by i.created_at desc limit 100",city);
  cases=cases.stream().filter(i->access.canView(city,((Number)i.get("ambulance_unit")).intValue(),i.get("hospital_code").toString())).toList();
  var hospitals=db.queryForList("select code,total_beds,icu_beds,icu_capacity,reserved_icu,occupied_icu,general_available,general_reserved,general_occupied,general_capacity,accepting,data_source from hospital where city=?",city);
  boolean demo=simulation.enabled(city);
  var metric=db.queryForMap("select count(*) as samples,percentile_cont(0.5) within group(order by response_seconds) as median_response_seconds from incident where city=? and status<>'CANCELLED' and response_seconds is not null and response_seconds>=0 and (?=false or created_at>=coalesce((select max(created_at) from event_outbox where city=? and event_type='DEMO_RESET'),'-infinity'::timestamptz))",city,demo,city);
  metric.put("scope",demo?"Current demo run":"Recorded response history");
  metric.put("mode",demo?"DEMO":"LIVE");
  return Map.of("incidents",cases,"capacity",hospitals,"metrics",metric);
 }
 @GetMapping("/api/incidents/{id}/history") List<Map<String,Object>> history(@PathVariable UUID id){view(id);return db.queryForList("select from_status,to_status,actor,reason,created_at from incident_history where incident_id=? order by created_at,id",id);}
 @PostMapping("/api/incidents/{id}/transition") ResponseEntity<Void> transition(@PathVariable UUID id,@Valid @RequestBody TransitionRequest body){workflow.transition(id,body.status(),body.reason());return ResponseEntity.noContent().build();}
 @PostMapping("/api/incidents/{id}/hospital-decision") ResponseEntity<Void> decision(@PathVariable UUID id,@Valid @RequestBody DecisionRequest body){workflow.decision(id,body.accepted(),body.reason());return ResponseEntity.noContent().build();}
 @PostMapping("/api/incidents/{id}/reassign") ResponseEntity<Void> reassign(@PathVariable UUID id){workflow.reassign(id);return ResponseEntity.noContent().build();}
 @PostMapping("/api/incidents/{id}/discharge") ResponseEntity<Void> discharge(@PathVariable UUID id){workflow.discharge(id);return ResponseEntity.noContent().build();}
 @Transactional
 @PatchMapping("/api/zones/{city}/hospitals/{code}/accepting") ResponseEntity<Void> accepting(@PathVariable String city,@PathVariable String code,@RequestBody Map<String,Boolean> request){access.hospital(city,code);if(!request.containsKey("accepting"))throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Accepting value required");db.update("update hospital set accepting=?,updated_at=now() where city=? and code=?",request.get("accepting"),city,code);workflow.event("HOSPITAL_RECEIVING_CHANGED",city,null,"Hospital receiving status changed");return ResponseEntity.noContent().build();}
 @GetMapping("/api/notifications") List<Map<String,Object>> notifications(){return db.queryForList("select id,incident_id,kind,message,read_at,created_at from notification where user_id=? order by created_at desc limit 100",access.userId());}
 @PatchMapping("/api/notifications/{id}/read") ResponseEntity<Void> read(@PathVariable UUID id){if(db.update("update notification set read_at=coalesce(read_at,now()) where id=? and user_id=?",id,access.userId())!=1)throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Notification not found");return ResponseEntity.noContent().build();}
 @Transactional
 @PostMapping("/api/admin/accounts") Map<String,Object> account(@Valid @RequestBody ScopedAccountRequest request){
  access.system();if(!Set.of("DISPATCHER","HOSPITAL_ADMIN","PARAMEDIC","SYSTEM_ADMIN").contains(request.role()))throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Unknown role");
  if(request.role().equals("HOSPITAL_ADMIN")&&request.hospitalCode()==null||request.role().equals("PARAMEDIC")&&request.ambulanceUnit()==null)throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Resource assignment is required");
  long user=db.queryForObject("insert into app_user(username,password_hash,role) values(?,?,?) returning id",Long.class,request.username(),passwords.encode(request.password()),request.role());
  if(request.role().equals("HOSPITAL_ADMIN"))db.update("insert into user_resource(user_id,city,hospital_code) values(?,?,?)",user,request.city(),request.hospitalCode());
  if(request.role().equals("PARAMEDIC"))db.update("insert into user_resource(user_id,city,ambulance_unit) values(?,?,?)",user,request.city(),request.ambulanceUnit());
  return Map.of("id",user,"username",request.username(),"role",request.role());
 }
 private void view(UUID id){var rows=db.queryForList("select city,ambulance_unit,hospital_code from incident where id=?",id);if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Incident not found");var row=rows.get(0);if(!access.canView(row.get("city").toString(),((Number)row.get("ambulance_unit")).intValue(),row.get("hospital_code").toString()))ResourceAccess.deny();}
}
