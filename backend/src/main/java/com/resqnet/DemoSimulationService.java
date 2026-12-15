package com.resqnet;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

@Service
class DemoSimulationService {
  private static final Logger log = LoggerFactory.getLogger(DemoSimulationService.class);
  @Value("${resqnet.demo.speed-meters-per-second:35}") private double speed = 35;
  @Value("${resqnet.demo.tick-ms:1000}") private long tickMillis = 1000;
  @Value("${resqnet.auth.local-demo:false}") private boolean localDemo;
  private final java.util.Set<String> fastForward = ConcurrentHashMap.newKeySet();
  Map<String,Object> settings(UUID id) {
    String value=redis.opsForValue().get("resqnet:demo-speed:"+id);
    return Map.of("enabled",localDemo,"multiplier",value==null?1:Integer.parseInt(value));
  }
  private double effectiveSpeed(UUID id) {
    String value=redis.opsForValue().get("resqnet:demo-speed:"+id);
    return Math.max(1,Math.min(250,speed))*(value==null?1:Integer.parseInt(value));
  }
  synchronized Map<String,Object> control(UUID id,String action,Integer multiplier) {
    if(!localDemo)throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Demo controls are disabled");
    var rows=db.queryForList("select i.city,i.status,a.gps_source from incident i join ambulance a on a.city=i.city and a.unit_number=i.ambulance_unit where i.id=?",id);
    if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Incident not found");
    var row=rows.get(0);String state=row.get("status").toString();
    if(!"DEMO".equals(row.get("gps_source"))||!enabled(row.get("city").toString()))throw new ResponseStatusException(HttpStatus.CONFLICT,"Start demo GPS first; LIVE trackers cannot use demo controls");
    if(java.util.Set.of("COMPLETED","CANCELLED","REJECTED","REASSIGNMENT_REQUIRED").contains(state))throw new ResponseStatusException(HttpStatus.CONFLICT,"Incident is not an active demo assignment");
    if(action.equals("SPEED")) {
      if(multiplier==null||!java.util.Set.of(1,2,5,10,20).contains(multiplier))throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Supported speed: 1, 2, 5, 10, 20");
      redis.opsForValue().set("resqnet:demo-speed:"+id,multiplier.toString(),12,TimeUnit.HOURS);
    } else if(action.equals("REACH")) {
      if(!java.util.Set.of("EN_ROUTE","TRANSPORTING").contains(state))throw new ResponseStatusException(HttpStatus.CONFLICT,"Start the response or confirm pickup before advancing the route");
      workflow.record(id,state,state,"Operator requested DEMO road journey fast-forward to destination");
      fastForward.add(id+":"+state);
    } else workflow.confirmDemo(id,action);
    return Map.of("accepted",true,"action",action);
  }
  private final WorkflowService workflow;
  private final JdbcTemplate db;
  private final StringRedisTemplate redis;
  private final RoadRoutingService routing;
  private final SimpMessagingTemplate sockets;
  private final KafkaTemplate<String, Object> kafka;
  private final ConcurrentHashMap<String, Movement> movements = new ConcurrentHashMap<>();
  private final java.util.concurrent.ExecutorService dispatchWorkers = java.util.concurrent.Executors.newFixedThreadPool(4, task -> {
    Thread thread=new Thread(task,"demo-dispatch-road-loader");thread.setDaemon(true);return thread;
  });
  private final ConcurrentHashMap<String, java.util.concurrent.CompletableFuture<RoadRouteDto>> dispatchRoutes=new ConcurrentHashMap<>();
  private final ConcurrentHashMap<String,Long> dispatchRetryAt=new ConcurrentHashMap<>();
  private final ConcurrentHashMap<String,String> routeErrors=new ConcurrentHashMap<>();
  private Movement loadMovement(String key,String city,String phase,double fromLat,double fromLon,double toLat,double toLon){
    Movement current=movements.get(key);
    if(current!=null&&current.phase.equals(phase))return current;
    String request=key+"/"+phase;
    if(System.currentTimeMillis()<dispatchRetryAt.getOrDefault(request,0L))return null;
    var future=dispatchRoutes.get(request);
    if(future==null){
      if(dispatchRoutes.size()>=32)return null;
      dispatchRoutes.computeIfAbsent(request,k->java.util.concurrent.CompletableFuture.supplyAsync(()->routing.route(fromLat,fromLon,toLat,toLon),dispatchWorkers));
      return null;
    }
    if(!future.isDone())return null;
    dispatchRoutes.remove(request,future);
    try{
      RoadRouteDto route=future.join();
      Movement movement=new Movement(city,phase,route.coordinates(),route.distanceMeters());
      movements.put(key,movement);routeErrors.remove(key);dispatchRetryAt.remove(request);return movement;
    }catch(Exception error){
      dispatchRetryAt.put(request,System.currentTimeMillis()+10000);routeErrors.put(key,"Road provider unavailable; retrying. Ambulance remains stationary.");return null;
    }
  }
  private final java.util.concurrent.ExecutorService patrolWorkers = java.util.concurrent.Executors.newFixedThreadPool(2, task -> {
    Thread thread = new Thread(task, "demo-patrol-road-loader"); thread.setDaemon(true); return thread;
  });
  private final ConcurrentHashMap<String, java.util.concurrent.CompletableFuture<RoadRouteDto>> patrolRoutes = new ConcurrentHashMap<>();
  private final ConcurrentHashMap<String, Long> patrolRetryAt = new ConcurrentHashMap<>();
  @jakarta.annotation.PreDestroy void closePatrolWorkers() { patrolWorkers.shutdownNow(); dispatchWorkers.shutdownNow(); }
  @Value("${resqnet.demo.auto-start:false}")
  private boolean autoStart;

  @EventListener(ApplicationReadyEvent.class)
  void initializeDemoFleet() {
    if (autoStart) ZoneSeeder.CENTERS.keySet().forEach(this::start);
  }

  DemoSimulationService(JdbcTemplate db, StringRedisTemplate redis, RoadRoutingService routing,
                        SimpMessagingTemplate sockets, KafkaTemplate<String, Object> kafka, WorkflowService workflow) {
    this.db = db; this.redis = redis; this.routing = routing; this.sockets = sockets; this.kafka = kafka; this.workflow=workflow;
  }

  void start(String city) {
    requireCity(city);
    redis.opsForValue().set(key(city), "true", 12, TimeUnit.HOURS);
    db.update("update ambulance set gps_source='DEMO',location_updated_at=now(),updated_at=now() " +
      "where city=? and gps_source<>'LIVE'", city);
    log.info("Demo GPS started for zone {}", city);
  }

  void stop(String city) {
    requireCity(city);
    redis.delete(key(city));
    db.update("update ambulance set gps_source='SEED',location_updated_at='epoch',updated_at=now() " +
      "where city=? and gps_source='DEMO'", city);
    movements.entrySet().removeIf(entry -> city.equals(entry.getValue().city));
    log.info("Demo GPS stopped for zone {}", city);
  }

  void clearMovement(String city,List<String> ids){
    movements.entrySet().removeIf(entry->city.equals(entry.getValue().city));
    dispatchRoutes.entrySet().removeIf(entry->{if(ids.stream().anyMatch(id->entry.getKey().startsWith(id+"/"))){entry.getValue().cancel(true);return true;}return false;});
    fastForward.removeIf(key->ids.stream().anyMatch(id->key.startsWith(id+":")));
    ids.forEach(id->{routeErrors.remove(id);redis.delete("resqnet:demo-speed:"+id);});
  }
  boolean enabled(String city) { return Boolean.TRUE.equals(redis.hasKey(key(city))); }
  Map<String,Object> routeSnapshot(UUID incident){
    Movement m=movements.get(incident.toString());
    if(m==null)return Map.of("loading",true,"error",routeErrors.getOrDefault(incident.toString(),""));
    double remaining=Math.max(0,m.distanceMeters-m.progressMeters);
    return Map.of("coordinates",m.points,"distanceMeters",remaining,"durationSeconds",remaining/effectiveSpeed(incident),"phase",m.phase,"remainingCoordinates",remainingGeometry(m));
  }

  private List<List<Double>> remainingGeometry(Movement m){
    double total=0;for(int i=1;i<m.points.size();i++)total+=distance(m.points.get(i-1),m.points.get(i));
    double target=total*(m.distanceMeters<=0?1:Math.min(1,m.progressMeters/m.distanceMeters));
    int index=1;while(index<m.points.size()-1&&target>distance(m.points.get(index-1),m.points.get(index))){target-=distance(m.points.get(index-1),m.points.get(index));index++;}
    Point point=interpolate(m.points,m.distanceMeters<=0?1:m.progressMeters/m.distanceMeters);
    List<List<Double>> result=new ArrayList<>();result.add(List.of(point.lat,point.lon));result.addAll(m.points.subList(index,m.points.size()));return result;
  }
  private static String key(String city) { return "resqnet:demo-gps:" + city; }
  private static void requireCity(String city) {
    if (!ZoneSeeder.CENTERS.containsKey(city)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown zone");
  }

  @Scheduled(fixedDelayString = "${resqnet.demo.tick-ms:1000}")
  void tick() {
    db.update("update ambulance a set location_updated_at=now() where gps_source='DEMO' and status='DISPATCHED' and exists(select 1 from incident i where i.city=a.city and i.ambulance_unit=a.unit_number and i.status in ('ASSIGNED','ACCEPTED','EN_ROUTE','TRANSPORTING','ARRIVED_AT_SCENE','ARRIVED_AT_HOSPITAL','HANDOVER_COMPLETED'))");
    if(localDemo)db.query("select i.id,i.city from incident i join ambulance a on a.city=i.city and a.unit_number=i.ambulance_unit where i.status in ('ASSIGNED','DISPATCHED') and a.gps_source='DEMO'",(r,n)->Map.entry(r.getObject(1,UUID.class),r.getString(2))).forEach(entry->{
      if(enabled(entry.getValue()))try{workflow.demoTransition(entry.getKey(),"ACCEPTED");}catch(Exception e){log.debug("Automatic demo acceptance deferred: {}",e.getMessage());}
    });
    db.query("select i.id,i.city from incident i join ambulance a on a.city=i.city and a.unit_number=i.ambulance_unit where i.status='ACCEPTED' and a.gps_source='DEMO'",(r,n)->Map.entry(r.getObject(1,UUID.class),r.getString(2))).forEach(entry->{
      if(enabled(entry.getValue()))try{workflow.demoTransition(entry.getKey(),"EN_ROUTE");}catch(Exception e){log.debug("Demo departure deferred: {}",e.getMessage());}
    });
    var active = db.query("select i.id,i.city,i.status,i.latitude,i.longitude,i.ambulance_unit,i.hospital_code," +
        "a.latitude,a.longitude,a.heading,h.latitude,h.longitude " +
        "from incident i join ambulance a on a.city=i.city and a.unit_number=i.ambulance_unit " +
        "join hospital h on h.city=i.city and h.code=i.hospital_code " +
        "where i.status in ('EN_ROUTE','TRANSPORTING') and a.gps_source='DEMO' and (i.status='EN_ROUTE' or exists(select 1 from hospital_reservation r where r.incident_id=i.id and r.status='ACCEPTED'))",
      (r, n) -> new Dispatch(r.getObject(1, UUID.class), r.getString(2), r.getString(3),
        r.getDouble(4), r.getDouble(5), r.getInt(6), r.getString(7), r.getDouble(8),
        r.getDouble(9), r.getInt(10), r.getDouble(11), r.getDouble(12)));

    for (Dispatch dispatch : active) {
      if (!enabled(dispatch.city)) continue;
      try { move(dispatch); }
      catch (Exception e) { log.warn("Could not advance demo ambulance {} in {}: {}", dispatch.unit, dispatch.city, e.getMessage()); }
    }
    var activeIds=active.stream().map(d->d.id.toString()).collect(java.util.stream.Collectors.toSet());
    movements.keySet().removeIf(id->!id.contains(":")&&!activeIds.contains(id));
    dispatchRoutes.entrySet().removeIf(entry->{String id=entry.getKey().split("/")[0];if(!id.startsWith("return:")&&!activeIds.contains(id)){entry.getValue().cancel(true);return true;}return false;});
    moveReturningUnits();
    refreshIdleDemoGps();
  }

  private void move(Dispatch d) {
    String phase = d.status.equals("EN_ROUTE") ? "SCENE" : "HOSPITAL:"+d.hospital;
    String cacheKey = d.id.toString();
    Movement movement=loadMovement(cacheKey,d.city,phase,d.ambulanceLat,d.ambulanceLon,phase.equals("SCENE")?d.incidentLat:d.hospitalLat,phase.equals("SCENE")?d.incidentLon:d.hospitalLon);
    if(movement==null)return;

    movement.progressMeters = Math.min(movement.distanceMeters,
      movement.progressMeters + effectiveSpeed(d.id) * movement.elapsed(tickMillis));
    if(fastForward.remove(d.id+":"+d.status))movement.progressMeters=movement.distanceMeters;
    Point point = interpolate(movement.points, movement.distanceMeters <= 0 ? 1 : movement.progressMeters / movement.distanceMeters);
    int heading = heading(d.ambulanceLat, d.ambulanceLon, point.lat, point.lon);
    int changed = db.update("update ambulance set latitude=?,longitude=?,heading=?,gps_source='DEMO',location_updated_at=now(),updated_at=now() " +
      "where city=? and unit_number=? and gps_source='DEMO' and status='DISPATCHED'", point.lat, point.lon, heading, d.city, d.unit);
    if (changed == 0) { movements.remove(cacheKey); return; }

    boolean arrived = movement.progressMeters >= movement.distanceMeters;

    Map<String, Object> event = Map.ofEntries(Map.entry("type", "AMBULANCE_LOCATION"), Map.entry("city", d.city),
      Map.entry("incidentId", d.id.toString()), Map.entry("unitNumber", d.unit), Map.entry("latitude", point.lat),
      Map.entry("longitude", point.lon), Map.entry("heading", heading),
      Map.entry("status", "DISPATCHED"),
      Map.entry("remainingDistanceMeters",Math.max(0,movement.distanceMeters-movement.progressMeters)),
      Map.entry("remainingEtaSeconds",Math.max(0,movement.distanceMeters-movement.progressMeters)/effectiveSpeed(d.id)),
      Map.entry("phase", phase), Map.entry("gpsSource", "DEMO"), Map.entry("updatedAt", Instant.now().toString()));
    sockets.convertAndSend("/topic/zones/" + d.city + "/ambulances", event);
    db.queryForList("select distinct u.id from app_user u join user_resource s on s.user_id=u.id where u.enabled and s.city=? and (s.ambulance_unit=? or s.hospital_code=?)",Long.class,d.city,d.unit,d.hospital)
      .forEach(user->sockets.convertAndSendToUser(user.toString(),"/queue/events",event));
    try { kafka.send("resqnet.events", d.city, event); }
    catch (Exception e) { log.debug("Kafka demo telemetry publish failed: {}", e.getMessage()); }
    if(arrived){workflow.demoTransition(d.id,phase.equals("SCENE")?"ARRIVED_AT_SCENE":"ARRIVED_AT_HOSPITAL");movements.remove(cacheKey);}
  }

  private void moveReturningUnits() {
    var returning = db.query("select city,unit_number,latitude,longitude,heading,home_latitude,home_longitude " +
        "from ambulance where gps_source='DEMO' and status='RETURNING'",
      (r,n) -> new ReturningUnit(r.getString(1),r.getInt(2),r.getDouble(3),r.getDouble(4),
        r.getInt(5),r.getDouble(6),r.getDouble(7)));
    for (ReturningUnit unit : returning) {
      if (!enabled(unit.city)) continue;
      try {
        String cacheKey="return:"+unit.city+":"+unit.unit;
        Movement movement=loadMovement(cacheKey,unit.city,"RETURNING",unit.latitude,unit.longitude,unit.homeLat,unit.homeLon);
        if(movement==null)continue;
        movement.progressMeters=Math.min(movement.distanceMeters,movement.progressMeters+Math.max(1,Math.min(250,speed))*movement.elapsed(tickMillis));
        Point point=interpolate(movement.points,movement.distanceMeters<=0?1:movement.progressMeters/movement.distanceMeters);
        int heading=heading(unit.latitude,unit.longitude,point.lat,point.lon);boolean arrived=movement.progressMeters>=movement.distanceMeters;
        int changed = db.update("update ambulance set latitude=?,longitude=?,heading=?,status=?,location_updated_at=now(),updated_at=now() where city=? and unit_number=? and status='RETURNING' and gps_source='DEMO'",point.lat,point.lon,heading,arrived?"AVAILABLE":"RETURNING",unit.city,unit.unit);
        if (changed == 0 || arrived) movements.remove(cacheKey);
        if (changed == 0) continue;
        Map<String,Object> event=Map.of("type","AMBULANCE_LOCATION","city",unit.city,"unitNumber",unit.unit,"latitude",point.lat,"longitude",point.lon,"heading",heading,"status",arrived?"AVAILABLE":"RETURNING","phase",arrived?"IDLE":"RETURNING","gpsSource","DEMO","updatedAt",Instant.now().toString());
        sockets.convertAndSend("/topic/zones/"+unit.city+"/ambulances",event);try{kafka.send("resqnet.events",unit.city,event);}catch(Exception ignored){}
      } catch(Exception e) { log.warn("Could not return demo ambulance {} to its hub: {}",unit.unit,e.getMessage()); }
    }
  }

  private void refreshIdleDemoGps() {
    for (String city : ZoneSeeder.CENTERS.keySet()) {
      if (!enabled(city)) continue;
      // Freshness updates must not wait for external routing requests.
      db.update("update ambulance set location_updated_at=now() where city=? and gps_source='DEMO' and status='AVAILABLE'",city);
      if (!Boolean.TRUE.equals(redis.hasKey("resqnet:active-map:"+city))) continue;
      var idle=db.query("select unit_number,latitude,longitude,home_latitude,home_longitude from ambulance where city=? and gps_source='DEMO' and status='AVAILABLE' order by unit_number",
        (r,n)->new ReturningUnit(city,r.getInt(1),r.getDouble(2),r.getDouble(3),0,r.getDouble(4),r.getDouble(5)),city);
      var idleKeys=idle.stream().map(unit->"patrol:"+unit.city+":"+unit.unit).collect(java.util.stream.Collectors.toSet());
      movements.keySet().removeIf(key->key.startsWith("patrol:"+city+":")&&!idleKeys.contains(key));
      patrolRoutes.entrySet().removeIf(entry->{
        if(entry.getKey().startsWith("patrol:"+city+":")&&!idleKeys.contains(entry.getKey())){entry.getValue().cancel(true);return true;}
        return false;
      });
      for (ReturningUnit unit : idle) patrol(unit);
    }
  }

  private void patrol(ReturningUnit unit) {
    String key="patrol:"+unit.city+":"+unit.unit;
    Movement movement=movements.get(key);
    if(movement==null){
      var future=patrolRoutes.get(key);
      if(future==null){
        if(patrolRoutes.size()>=6 || System.currentTimeMillis()<patrolRetryAt.getOrDefault(key,0L))return;
        // Small independent loops around each home maintain coverage and spacing.
        double angle=Math.toRadians((unit.unit*137)%360);
        double targetLat=unit.homeLat+0.005*Math.sin(angle),targetLon=unit.homeLon+0.005*Math.cos(angle);
        boolean away=distance(List.of(unit.latitude,unit.longitude),List.of(unit.homeLat,unit.homeLon))>120;
        if(away){targetLat=unit.homeLat;targetLon=unit.homeLon;}
        final double lat=targetLat,lon=targetLon;
        patrolRoutes.put(key,java.util.concurrent.CompletableFuture.supplyAsync(()->routing.route(unit.latitude,unit.longitude,lat,lon),patrolWorkers));
        return;
      }
      if(!future.isDone())return;
      patrolRoutes.remove(key);
      try{
        RoadRouteDto route=future.join();
        if(route.distanceMeters()>3000 || route.distanceMeters()<5)throw new IllegalStateException("No suitable local patrol road");
        movement=new Movement(unit.city,"PATROL",route.coordinates(),route.distanceMeters());
        movements.put(key,movement);
      }catch(Exception error){patrolRetryAt.put(key,System.currentTimeMillis()+60000);return;}
    }
    movement.progressMeters=Math.min(movement.distanceMeters,movement.progressMeters+Math.max(1,Math.min(250,speed))*movement.elapsed(tickMillis));
    Point point=interpolate(movement.points,movement.progressMeters/movement.distanceMeters);
    int heading=heading(unit.latitude,unit.longitude,point.lat,point.lon);
    int changed=db.update("update ambulance set latitude=?,longitude=?,heading=?,location_updated_at=now(),updated_at=now() where city=? and unit_number=? and status='AVAILABLE' and gps_source='DEMO'",
      point.lat,point.lon,heading,unit.city,unit.unit);
    if(changed==0 || movement.progressMeters>=movement.distanceMeters)movements.remove(key);
    if(changed==0)return;
    sockets.convertAndSend("/topic/zones/"+unit.city+"/ambulances",Map.of("type","AMBULANCE_LOCATION","city",unit.city,"unitNumber",unit.unit,
      "latitude",point.lat,"longitude",point.lon,"heading",heading,"status","AVAILABLE","phase","PATROL","gpsSource","DEMO","updatedAt",Instant.now().toString()));
  }

  private static Point interpolate(List<List<Double>> points, double fraction) {
    if (points.isEmpty()) throw new IllegalStateException("Road route contains no coordinates");
    if (points.size() == 1) return new Point(points.get(0).get(0), points.get(0).get(1));
    List<Double> lengths = new ArrayList<>(); double total = 0;
    for (int i = 1; i < points.size(); i++) {
      double length = distance(points.get(i - 1), points.get(i)); lengths.add(length); total += length;
    }
    double target = Math.max(0, Math.min(1, fraction)) * total;
    for (int i = 0; i < lengths.size(); i++) {
      double length = lengths.get(i);
      if (target <= length || i == lengths.size() - 1) {
        double t = length == 0 ? 0 : target / length;
        return new Point(points.get(i).get(0) + (points.get(i + 1).get(0) - points.get(i).get(0)) * t,
          points.get(i).get(1) + (points.get(i + 1).get(1) - points.get(i).get(1)) * t);
      }
      target -= length;
    }
    List<Double> last = points.get(points.size() - 1); return new Point(last.get(0), last.get(1));
  }

  private static double distance(List<Double> a, List<Double> b) {
    double lat = Math.toRadians(b.get(0) - a.get(0)), lon = Math.toRadians(b.get(1) - a.get(1));
    double x = Math.sin(lat / 2) * Math.sin(lat / 2) + Math.cos(Math.toRadians(a.get(0))) *
      Math.cos(Math.toRadians(b.get(0))) * Math.sin(lon / 2) * Math.sin(lon / 2);
    return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  }
  private static int heading(double lat1, double lon1, double lat2, double lon2) {
    double dLon = Math.toRadians(lon2 - lon1);
    double y = Math.sin(dLon) * Math.cos(Math.toRadians(lat2));
    double x = Math.cos(Math.toRadians(lat1)) * Math.sin(Math.toRadians(lat2)) -
      Math.sin(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.cos(dLon);
    return (int) Math.round((Math.toDegrees(Math.atan2(y, x)) + 360) % 360);
  }

  private record Point(double lat, double lon) {}
  private static final class Movement {
    final String city, phase; final List<List<Double>> points; final double distanceMeters; volatile double progressMeters;
    long lastStep=System.nanoTime();
    double elapsed(long interval){long now=System.nanoTime();double seconds=Math.min(3,Math.max(0,(now-lastStep)/1_000_000_000.0));lastStep=now;return seconds;}
    Movement(String city, String phase, List<List<Double>> points, double distanceMeters) {
      this.city = city; this.phase = phase; this.points = points; this.distanceMeters = distanceMeters;
    }
  }
  private record Dispatch(UUID id, String city, String status, double incidentLat, double incidentLon,
                          int unit, String hospital, double ambulanceLat, double ambulanceLon, int heading,
                          double hospitalLat, double hospitalLon) {}
  private record ReturningUnit(String city,int unit,double latitude,double longitude,int heading,double homeLat,double homeLon) {}
}
