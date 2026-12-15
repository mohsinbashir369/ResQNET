package com.resqnet;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class IncidentLifecycleTest {
 @Test void completeHumanConfirmedWorkflow(){String[] states={"ASSIGNED","ACCEPTED","EN_ROUTE","ARRIVED_AT_SCENE","TRANSPORTING","ARRIVED_AT_HOSPITAL","HANDOVER_COMPLETED","COMPLETED"};for(int i=1;i<states.length;i++)assertTrue(IncidentLifecycle.permits(states[i-1],states[i]));}
 @Test void cannotSkipPatientHandover(){assertFalse(IncidentLifecycle.permits("TRANSPORTING","COMPLETED"));assertFalse(IncidentLifecycle.permits("ASSIGNED","TRANSPORTING"));}
 @Test void terminalStatesCannotRestart(){assertFalse(IncidentLifecycle.permits("COMPLETED","ACCEPTED"));assertFalse(IncidentLifecycle.permits("CANCELLED","ASSIGNED"));}
 @Test void cancellationMustNotReleaseAnAdmittedBed(){assertFalse(IncidentLifecycle.permits("ARRIVED_AT_HOSPITAL","CANCELLED"));assertFalse(IncidentLifecycle.permits("TRANSPORTING","CANCELLED"));assertTrue(IncidentLifecycle.permits("EN_ROUTE","CANCELLED"));}
 @Test void rejectedCasesRequireAnExplicitReassignment(){assertTrue(IncidentLifecycle.permits("REASSIGNMENT_REQUIRED","ASSIGNED"));assertFalse(IncidentLifecycle.permits("REASSIGNMENT_REQUIRED","TRANSPORTING"));}
}
