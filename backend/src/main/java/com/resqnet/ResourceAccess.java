package com.resqnet;

import org.springframework.stereotype.Service;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import java.util.*;

@Service
class ResourceAccess {
 private final JdbcTemplate db;
 ResourceAccess(JdbcTemplate db){this.db=db;}
 Authentication authentication(){return SecurityContextHolder.getContext().getAuthentication();}
 String role(){var a=authentication();return a==null||a.getAuthorities().isEmpty()?"GUEST":a.getAuthorities().iterator().next().getAuthority().replace("ROLE_","");}
 String actor(){var a=authentication();return a==null?"SYSTEM":a.getName();}
 long userId(){var rows=db.query("select id from app_user where username=? and role=? and enabled=true",(r,n)->r.getLong(1),actor(),role());if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Session account unavailable");return rows.get(0);}
 boolean operations(){return Set.of("DISPATCHER","SYSTEM_ADMIN").contains(role());}
 void dispatch(){if(!operations())deny();}
 void system(){if(!role().equals("SYSTEM_ADMIN"))deny();}
 boolean ownsHospital(String city,String code){return role().equals("SYSTEM_ADMIN")||role().equals("HOSPITAL_ADMIN")&&db.queryForObject("select count(*) from user_resource where user_id=? and city=? and hospital_code=?",Integer.class,userId(),city,code)>0;}
 boolean ownsUnit(String city,int unit){return role().equals("SYSTEM_ADMIN")||role().equals("PARAMEDIC")&&db.queryForObject("select count(*) from user_resource where user_id=? and city=? and ambulance_unit=?",Integer.class,userId(),city,unit)>0;}
 void hospital(String city,String code){if(!ownsHospital(city,code))deny();}
 void unit(String city,int unit){if(!ownsUnit(city,unit))deny();}
 boolean canView(String city,int unit,String hospital){return operations()||ownsHospital(city,hospital)||ownsUnit(city,unit);}
 static void deny(){throw new ResponseStatusException(HttpStatus.FORBIDDEN,"This action is outside your assigned role or resources");}
 List<Map<String,Object>> resources(){return db.queryForList("select city,hospital_code,ambulance_unit from user_resource where user_id=?",userId());}
}
