package com.resqnet;
import org.springframework.web.bind.annotation.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.kafka.core.KafkaAdmin;
import org.apache.kafka.clients.admin.AdminClient;
import java.util.*;
import java.util.concurrent.TimeUnit;
@RestController
class SystemMeasurements {
 private final JdbcTemplate db;private final StringRedisTemplate redis;private final KafkaAdmin kafka;private final ResourceAccess access;
 private final HealthChanges changes=new HealthChanges();
 private final java.util.Queue<String> pending=new java.util.concurrent.ConcurrentLinkedQueue<>();
 SystemMeasurements(JdbcTemplate db,StringRedisTemplate redis,KafkaAdmin kafka,ResourceAccess access){this.db=db;this.redis=redis;this.kafka=kafka;this.access=access;}
 @GetMapping("/api/system/measurements") Map<String,Object> measure(){
  access.dispatch();return probe();
 }
 @org.springframework.scheduling.annotation.Scheduled(initialDelay=15000,fixedDelay=15000)
 void monitor(){probe();}
 private synchronized Map<String,Object> probe(){
  Map<String,Object> result=new HashMap<>();
  try{db.queryForObject("select 1",Integer.class);result.put("database","UP");}catch(Exception e){result.put("database","UNAVAILABLE");}
  try(var connection=redis.getConnectionFactory().getConnection()){result.put("redis","PONG".equals(connection.ping())?"UP":"UNAVAILABLE");}catch(Exception e){result.put("redis","UNAVAILABLE");}
  try(var admin=AdminClient.create(kafka.getConfigurationProperties())){result.put("kafka",admin.describeCluster().nodes().get(2,TimeUnit.SECONDS).isEmpty()?"UNAVAILABLE":"UP");}catch(Exception e){result.put("kafka","UNAVAILABLE");}
  for(String service:List.of("database","redis","kafka"))changes.update(service,result.get(service).toString()).ifPresent(message->{if(pending.size()<50)pending.add(message);});
  if("UP".equals(result.get("database")))while(!pending.isEmpty()){
   String message=pending.poll();
   try{db.update("insert into notification(id,user_id,kind,message) select gen_random_uuid(),id,'SYSTEM_SERVICE_STATUS',? from app_user where enabled and role in ('DISPATCHER','SYSTEM_ADMIN')",message);}
   catch(Exception unavailable){pending.add(message);break;}
  }
  try{result.put("outboxPending",db.queryForObject("select count(*) from event_outbox where published_at is null",Long.class));}catch(Exception e){result.put("outboxPending","Unavailable");}
  result.put("consumerLag","Not measured (no consumer group)");result.put("lockConflicts","Not measured");result.put("routing","Request-based OSRM estimates; no live traffic feed");result.put("measuredAt",java.time.Instant.now().toString());
  return result;
 }
 static class HealthChanges {
  private final Map<String,String> previous=new HashMap<>();
  Optional<String> update(String service,String status){String before=previous.put(service,status);return Objects.equals(before,status)||before==null&&"UP".equals(status)?Optional.empty():Optional.of(service+" observed "+status+" at "+java.time.Instant.now());}
 }
}
