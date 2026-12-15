package com.resqnet;
import org.springframework.stereotype.Component;
import org.springframework.context.event.EventListener;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import java.util.*;
@Component
class LocalDemoAccounts {
 private final JdbcTemplate db;private final PasswordEncoder encoder;
 @Value("${resqnet.auth.local-demo:false}") boolean local;
 @Value("${RESQNET_DISPATCHER_USERNAME:dispatcher}") String dispatcher;
 @Value("${RESQNET_DISPATCHER_PASSWORD:}") String dispatcherPassword;
 @Value("${RESQNET_SYSTEM_ADMIN_USERNAME:system-admin}") String system;
 @Value("${RESQNET_SYSTEM_ADMIN_PASSWORD:}") String systemPassword;
 LocalDemoAccounts(JdbcTemplate db,PasswordEncoder encoder){this.db=db;this.encoder=encoder;}
 @EventListener(ApplicationReadyEvent.class) void initialize(){
  account(dispatcher,local&&dispatcherPassword.isBlank()?"password":dispatcherPassword,"DISPATCHER");
  account(system,local&&systemPassword.isBlank()?"password":systemPassword,"SYSTEM_ADMIN");
  if(!local)return;
  String hash=encoder.encode("password");
  for(String city:ZoneSeeder.CITY_NAMES){
   for(var row:db.queryForList("select code from hospital where city=?",city)){
    String code=row.get("code").toString(),name="hospital-"+city.toLowerCase(Locale.ROOT)+"-"+code.toLowerCase(Locale.ROOT);
    long id=demo(name,"HOSPITAL_ADMIN",hash);db.update("insert into user_resource(user_id,city,hospital_code) values(?,?,?) on conflict do nothing",id,city,code);
   }
   for(var row:db.queryForList("select unit_number from ambulance where city=?",city)){
    int unit=((Number)row.get("unit_number")).intValue();long id=demo("medic-"+city.toLowerCase(Locale.ROOT)+"-"+unit,"PARAMEDIC",hash);
    db.update("insert into user_resource(user_id,city,ambulance_unit) values(?,?,?) on conflict do nothing",id,city,unit);
   }
  }
  // Existing shared local logins retain only one explicit resource assignment.
  db.update("insert into user_resource(user_id,city,hospital_code) select id,'Bengaluru','H-01' from app_user where username='admin' and role='HOSPITAL_ADMIN' on conflict do nothing");
  db.update("insert into user_resource(user_id,city,ambulance_unit) select id,'Bengaluru',101 from app_user where username='admin' and role='PARAMEDIC' on conflict do nothing");
 }
 private void account(String name,String password,String role){
  if(password.isBlank())throw new IllegalStateException("Set credentials for "+role+" or explicitly enable local demo mode");
  if(!local&&(password.equals("password")||password.length()<12))throw new IllegalStateException("Non-local account passwords must have at least 12 characters and cannot be demo credentials");
  demo(name,role,encoder.encode(password));
 }
 private long demo(String name,String role,String hash){db.update("insert into app_user(username,password_hash,role) values(?,?,?) on conflict(username,role) do nothing",name,hash,role);return db.queryForObject("select id from app_user where username=? and role=?",Long.class,name,role);}
}
