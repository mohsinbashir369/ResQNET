package com.resqnet;
import java.util.*;
final class IncidentLifecycle {
 static final Set<String> TERMINAL=Set.of("COMPLETED","CANCELLED");
 static final Map<String,Set<String>> EDGES=Map.ofEntries(
  Map.entry("DISPATCHED",Set.of("ACCEPTED","REJECTED","CANCELLED")),Map.entry("ASSIGNED",Set.of("ACCEPTED","REJECTED","CANCELLED")),
  Map.entry("ACCEPTED",Set.of("EN_ROUTE","CANCELLED")),Map.entry("EN_ROUTE",Set.of("ARRIVED_AT_SCENE","CANCELLED")),
  Map.entry("ARRIVED_AT_SCENE",Set.of("TRANSPORTING","CANCELLED")),Map.entry("TRANSPORTING",Set.of("ARRIVED_AT_HOSPITAL")),
  Map.entry("ARRIVED_AT_HOSPITAL",Set.of("HANDOVER_COMPLETED")),Map.entry("HANDOVER_COMPLETED",Set.of("COMPLETED")),
  Map.entry("REASSIGNMENT_REQUIRED",Set.of("ASSIGNED","CANCELLED")),Map.entry("REJECTED",Set.of("REASSIGNMENT_REQUIRED","CANCELLED")));
 static boolean permits(String from,String to){return EDGES.getOrDefault(from,Set.of()).contains(to);}
 private IncidentLifecycle(){}
}
