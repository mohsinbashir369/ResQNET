package com.resqnet;
import org.springframework.stereotype.Component;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.WebSocketHandlerDecorator;
import org.springframework.scheduling.annotation.Scheduled;
import java.util.concurrent.ConcurrentHashMap;
@Component
class SocketSessions {
 private final StringRedisTemplate redis;private final ConcurrentHashMap<String,WebSocketSession> sessions=new ConcurrentHashMap<>();
 SocketSessions(StringRedisTemplate redis){this.redis=redis;}
 WebSocketHandler decorate(WebSocketHandler handler){return new WebSocketHandlerDecorator(handler){
  @Override public void afterConnectionEstablished(WebSocketSession session)throws Exception{sessions.put(session.getId(),session);super.afterConnectionEstablished(session);}
  @Override public void afterConnectionClosed(WebSocketSession session,CloseStatus status)throws Exception{sessions.remove(session.getId());super.afterConnectionClosed(session,status);}
 };}
 boolean valid(String id){var session=sessions.get(id);if(session==null)return false;Object token=session.getAttributes().get("bearer");return token!=null&&Boolean.TRUE.equals(redis.hasKey("resqnet:session:"+token));}
 @Scheduled(fixedDelay=3000) void expire(){for(var session:sessions.values())if(session.getAttributes().get("bearer")!=null&&!valid(session.getId()))try{session.close(CloseStatus.POLICY_VIOLATION);}catch(Exception ignored){}}
}
