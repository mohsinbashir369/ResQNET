package com.resqnet;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.util.List;
import org.springframework.data.redis.core.StringRedisTemplate;
class MedicalFacilityTest {
 @SuppressWarnings("unchecked") List<MedicalFacilityDto> parse(String json)throws Exception {var service=new MedicalFacilityService(new ObjectMapper(),mock(StringRedisTemplate.class));var method=MedicalFacilityService.class.getDeclaredMethod("parse",String.class);method.setAccessible(true);return (List<MedicalFacilityDto>)method.invoke(service,json);}
 @Test void actualCoordinatesNamesAndAddressArePreserved()throws Exception {var rows=parse("{\"elements\":[{\"type\":\"node\",\"id\":7,\"lat\":12.9,\"lon\":77.6,\"tags\":{\"amenity\":\"hospital\",\"name\":\"Test fixture hospital\",\"addr:street\":\"Fixture street\",\"addr:city\":\"Bengaluru\"}}]}");assertEquals(12.9,rows.get(0).latitude());assertEquals("Test fixture hospital",rows.get(0).name());assertEquals("Fixture street, Bengaluru",rows.get(0).address());assertEquals("OpenStreetMap",rows.get(0).source());}
 @Test void duplicateOsmElementsAreNotDuplicated()throws Exception {assertEquals(1,parse("{\"elements\":[{\"id\":1,\"lat\":12.9,\"lon\":77.6,\"tags\":{\"amenity\":\"hospital\",\"name\":\"Fixture\"}},{\"id\":2,\"lat\":12.9001,\"lon\":77.6001,\"tags\":{\"amenity\":\"hospital\",\"name\":\"Fixture\"}}]}").size());}
 @Test void providerErrorIsNotCachedAsEmptyDirectory(){assertThrows(Exception.class,()->parse("{\"error\":\"provider unavailable\"}"));}
 @Test void nonfiniteAndOversizedBoundsAreRejected(){var service=new MedicalFacilityService(new ObjectMapper(),mock(StringRedisTemplate.class));assertThrows(Exception.class,()->service.byBounds("Bengaluru",false,Double.NaN,77,13,78));assertThrows(Exception.class,()->service.byBounds("Bengaluru",false,10,70,20,80));}
}
