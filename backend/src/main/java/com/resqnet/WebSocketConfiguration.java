package com.resqnet;

import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

import java.util.List;

@Configuration
@EnableWebSocketMessageBroker
class WebSocketConfiguration implements WebSocketMessageBrokerConfigurer {
  private final StringRedisTemplate redis;
  private final List<String> allowedOrigins;private final org.springframework.jdbc.core.JdbcTemplate db;private final SocketSessions sessions;
  WebSocketConfiguration(StringRedisTemplate redis,org.springframework.jdbc.core.JdbcTemplate db,SocketSessions sessions,
      @Value("${resqnet.web.allowed-origins:http://localhost:5173,http://127.0.0.1:5173}") String origins) {
    this.redis = redis;this.db=db;this.sessions=sessions;
    this.allowedOrigins = java.util.Arrays.stream(origins.split(",")).map(String::trim).filter(s -> !s.isEmpty()).toList();
  }

  @Override public void configureWebSocketTransport(org.springframework.web.socket.config.annotation.WebSocketTransportRegistration registry){registry.addDecoratorFactory(sessions::decorate);}
  @Override public void configureClientOutboundChannel(ChannelRegistration registration){registration.interceptors(new ChannelInterceptor(){
    @Override public Message<?> preSend(Message<?> message,MessageChannel channel){var header=StompHeaderAccessor.wrap(message);if(StompCommand.MESSAGE.equals(header.getCommand())&&!sessions.valid(header.getSessionId()))return null;return message;}
  });}

  @Override public void configureMessageBroker(MessageBrokerRegistry registry) {
    registry.enableSimpleBroker("/topic", "/queue");
    registry.setApplicationDestinationPrefixes("/app");
  }

  @Override public void registerStompEndpoints(StompEndpointRegistry registry) {
    registry.addEndpoint("/ws").setAllowedOrigins(allowedOrigins.toArray(String[]::new));
  }

  @Override public void configureClientInboundChannel(ChannelRegistration registration) {
    registration.interceptors(new ChannelInterceptor() {
      @Override public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null) return message;
        if (StompCommand.CONNECT.equals(accessor.getCommand())) {
          String header = accessor.getFirstNativeHeader("authorization");
          if (header == null || !header.startsWith("Bearer ")) return null;
          String value = redis.opsForValue().get("resqnet:session:" + header.substring(7));
          if (value == null) return null;
          String[] account = value.split("\\|", 2);
          var ids=db.query("select id from app_user where username=? and role=? and enabled",(r,n)->r.getLong(1),account[0],account[1]);
          if(ids.isEmpty())throw new org.springframework.security.access.AccessDeniedException("Account disabled");
          accessor.setSessionAttributes(accessor.getSessionAttributes()==null?new java.util.HashMap<>():accessor.getSessionAttributes());
          accessor.getSessionAttributes().put("bearer",header.substring(7));
          accessor.setUser(new UsernamePasswordAuthenticationToken(ids.get(0).toString(), null,
            List.of(new SimpleGrantedAuthority("ROLE_" + account[1]))));
        } else if ((StompCommand.SUBSCRIBE.equals(accessor.getCommand()) || StompCommand.SEND.equals(accessor.getCommand()))
            && accessor.getUser() == null) {
          return null;
        }
        if(StompCommand.SUBSCRIBE.equals(accessor.getCommand())||StompCommand.SEND.equals(accessor.getCommand())){
          Object bearer=accessor.getSessionAttributes()==null?null:accessor.getSessionAttributes().get("bearer");
          if(bearer==null||!Boolean.TRUE.equals(redis.hasKey("resqnet:session:"+bearer)))throw new org.springframework.security.access.AccessDeniedException("Session expired");
          String destination=accessor.getDestination();
          boolean operator=accessor.getUser() instanceof org.springframework.security.core.Authentication auth && auth.getAuthorities().stream().anyMatch(a->a.getAuthority().equals("ROLE_DISPATCHER")||a.getAuthority().equals("ROLE_SYSTEM_ADMIN"));
          if(StompCommand.SEND.equals(accessor.getCommand())||!("/user/queue/events".equals(destination)||operator&&destination!=null&&destination.matches("/topic/zones/(Bengaluru|Delhi|Mumbai|Srinagar|Hyderabad|Chennai|Kolkata|Pune)/ambulances")))throw new org.springframework.security.access.AccessDeniedException("Destination is not authorized");
        }
        return message;
      }
    });
  }
}
