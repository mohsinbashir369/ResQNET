package com.resqnet;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class ServiceHealthTest {
 @Test void failuresAndRecoveryCreateOneNoticePerChange(){var state=new SystemMeasurements.HealthChanges();assertTrue(state.update("redis","UP").isEmpty());assertTrue(state.update("redis","UNAVAILABLE").orElseThrow().contains("UNAVAILABLE"));assertTrue(state.update("redis","UNAVAILABLE").isEmpty());assertTrue(state.update("redis","UP").orElseThrow().contains("UP"));}
 @Test void initialFailureIsReportedWithoutInventingAHealthyBaseline(){var state=new SystemMeasurements.HealthChanges();assertTrue(state.update("kafka","UNAVAILABLE").isPresent());assertTrue(state.update("database","UP").isEmpty());}
}
