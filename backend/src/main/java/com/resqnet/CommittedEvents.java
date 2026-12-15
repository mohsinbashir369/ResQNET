package com.resqnet;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import java.util.concurrent.TimeUnit;
@Service
class CommittedEvents {
 private final JdbcTemplate db;private final KafkaTemplate<String,Object> kafka;private final SimpMessagingTemplate sockets;private final StringRedisTemplate redis;private final ObjectMapper json;
 CommittedEvents(JdbcTemplate db,KafkaTemplate<String,Object> kafka,SimpMessagingTemplate sockets,StringRedisTemplate redis,ObjectMapper json){this.db=db;this.kafka=kafka;this.sockets=sockets;this.redis=redis;this.json=json;}
 @Scheduled(fixedDelay=1500) @Transactional
 public void publish(){
  var events=db.queryForList("select * from event_outbox where published_at is null order by created_at limit 5 for update skip locked");
  for(var event:events){
   String city=event.get("city").toString();
   Map<String,Object> payload=new HashMap<>();payload.put("eventId",event.get("id").toString());payload.put("type",event.get("event_type"));payload.put("city",city);payload.put("incidentId",event.get("incident_id"));payload.put("time",event.get("created_at").toString());
   try{
    kafka.send("resqnet.events",event.get("id").toString(),payload).get(3,TimeUnit.SECONDS);
    var users=event.get("incident_id")==null&&"REPORTED".equals(event.get("event_type"))
      ?db.queryForList("select id from app_user where enabled and role in ('DISPATCHER','SYSTEM_ADMIN')")
      :db.queryForList("select distinct u.id from app_user u join (select id from app_user where role in ('DISPATCHER','SYSTEM_ADMIN') union select s.user_id from user_resource s left join incident i on i.id=? and i.city=s.city where s.city=? and (?::uuid is null or s.hospital_code=i.hospital_code or s.ambulance_unit=i.ambulance_unit)) recipients on recipients.id=u.id where u.enabled",event.get("incident_id"),city,event.get("incident_id"));
    for(var user:users)sockets.convertAndSendToUser(user.get("id").toString(),"/queue/events",payload);
    redis.opsForList().leftPush("resqnet:telemetry",json.writeValueAsString(new EventDto(java.time.Instant.now().toString(),event.get("event_type").toString(),"Committed event "+event.get("id"))));redis.opsForList().trim("resqnet:telemetry",0,99);
    db.update("update event_outbox set published_at=now(),attempts=attempts+1 where id=?",event.get("id"));
   }catch(Exception error){db.update("update event_outbox set attempts=attempts+1 where id=?",event.get("id"));}
  }
 }
}
