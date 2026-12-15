package com.resqnet;

import jakarta.validation.Valid;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;
import java.time.Instant;

record IncidentReportDto(UUID id, String city, String type, String triage, double latitude,
                         double longitude, String notes, UUID incidentId, Instant createdAt,boolean requiresIcu,String specialty,boolean advancedSupport) {}

@RestController
class IncidentReportController {
  private final JdbcTemplate db;
  private final ResqnetService dispatch;private final ResourceAccess access;private final WorkflowService workflow;
  IncidentReportController(JdbcTemplate db, ResqnetService dispatch,ResourceAccess access,WorkflowService workflow) { this.db=db; this.dispatch=dispatch;this.access=access;this.workflow=workflow; }
  @GetMapping("/api/zones/{city}/reports")
  List<IncidentReportDto> reports(@PathVariable String city) {
    access.dispatch();return db.query("select * from incident_report where city=? and incident_id is null and cancelled_at is null order by created_at desc", this::row, city);
  }
  @Transactional
  @PostMapping("/api/zones/{city}/reports")
  IncidentReportDto report(@PathVariable String city, @Valid @RequestBody CreateIncidentRequest request) {
    access.dispatch();if (!ZoneSeeder.CENTERS.containsKey(city)) throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Unknown zone");
    if (!Set.of("Critical","Urgent","Standard").contains(request.triage())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Invalid triage");
    UUID id=UUID.randomUUID();
    db.update("insert into incident_report(id,city,type,triage,latitude,longitude,notes) values(?,?,?,?,?,?,?)",
      id,city,request.type(),request.triage(),request.latitude(),request.longitude(),request.notes());
    db.update("update incident_report set requires_icu=?,required_specialty=?,advanced_support=? where id=?",request.icu(),request.specialty(),Boolean.TRUE.equals(request.advancedSupport()),id);
    workflow.event("REPORTED",city,null,"New emergency reported at "+request.latitude()+", "+request.longitude());
    return db.queryForObject("select * from incident_report where id=?",this::row,id);
  }
  @Transactional
  @PostMapping("/api/reports/{id}/allocate")
  IncidentDto allocate(@PathVariable UUID id) {
    access.dispatch();List<IncidentReportDto> rows=db.query("select * from incident_report where id=? for update",this::row,id);
    if(rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Incident report not found");
    if(db.queryForObject("select cancelled_at is not null from incident_report where id=?",Boolean.class,id))throw new ResponseStatusException(HttpStatus.CONFLICT,"This report was cleared for a demonstration reset");
    var report=rows.get(0);
    if(report.incidentId()!=null) throw new ResponseStatusException(HttpStatus.CONFLICT,"This report already has an ambulance assigned. Refresh the incident list.");
    IncidentDto result=dispatch.create(report.city(),new CreateIncidentRequest(report.type(),report.triage(),report.latitude(),report.longitude(),report.notes(),report.requiresIcu(),report.specialty(),report.advancedSupport()));
    db.update("update incident_report set incident_id=? where id=?",UUID.fromString(result.id()),id);
    db.update("update incident set created_at=? where id=?",java.sql.Timestamp.from(report.createdAt()),UUID.fromString(result.id()));
    db.update("update incident_history set created_at=? where incident_id=? and to_status='REPORTED'",java.sql.Timestamp.from(report.createdAt()),UUID.fromString(result.id()));
    return result;
  }
  private IncidentReportDto row(java.sql.ResultSet r,int n) throws java.sql.SQLException {
    return new IncidentReportDto(r.getObject("id",UUID.class),r.getString("city"),r.getString("type"),r.getString("triage"),r.getDouble("latitude"),r.getDouble("longitude"),r.getString("notes"),r.getObject("incident_id",UUID.class),r.getTimestamp("created_at").toInstant(),r.getBoolean("requires_icu"),r.getString("required_specialty"),r.getBoolean("advanced_support"));
  }
}
