package com.resqnet;
import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
@Service
class GpsNotifications {
 private final JdbcTemplate db;private final Map<String,Long> lastNotice=new ConcurrentHashMap<>();
 GpsNotifications(JdbcTemplate db){this.db=db;}
 @Scheduled(fixedDelay=10000) public void detect(){
  var stale=db.queryForList("select city,unit_number from ambulance where gps_source='LIVE' and location_updated_at<now()-interval '20 seconds'");
  Set<String> keys=new HashSet<>();
  for(var unit:stale){String city=unit.get("city").toString();int number=((Number)unit.get("unit_number")).intValue();String key=city+":"+number;keys.add(key);if(System.currentTimeMillis()-lastNotice.getOrDefault(key,0L)<300000)continue;
   lastNotice.put(key,System.currentTimeMillis());
   String message="Vehicle GPS is stale: Rescue Unit "+number+" in "+city;
   db.update("insert into notification(id,user_id,kind,message) select gen_random_uuid(),u.id,'GPS_LOST',? from app_user u join (select id from app_user where role in ('DISPATCHER','SYSTEM_ADMIN') union select user_id from user_resource where city=? and ambulance_unit=? union select s.user_id from user_resource s join incident i on i.city=s.city and i.hospital_code=s.hospital_code where i.city=? and i.ambulance_unit=? and i.status not in ('COMPLETED','CANCELLED')) recipients on recipients.id=u.id where u.enabled",message,city,number,city,number);
  }
  lastNotice.keySet().removeIf(key->!keys.contains(key));
 }
}
