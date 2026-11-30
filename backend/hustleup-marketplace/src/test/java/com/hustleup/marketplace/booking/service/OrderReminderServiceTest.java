package com.hustleup.marketplace.booking.service;

import com.hustleup.common.model.Notification;
import com.hustleup.common.repository.NotificationRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class OrderReminderServiceTest {

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final NotificationRepository notifications = mock(NotificationRepository.class);
    private final OrderReminderService service = new OrderReminderService(jdbc, notifications);

    @Test
    void remindsTheSellerOnceAboutARequestWaitingForAReply() {
        UUID booking = UUID.randomUUID(), seller = UUID.randomUUID();
        when(jdbc.queryForList(anyString(), any(Object[].class))).thenReturn(
                List.of(Map.of("id", booking.toString(), "recipient", seller.toString(), "title", "Skin fade", "who", "Ola")));
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any(Object[].class))).thenReturn(0, 1);

        assertThat(service.remindSellersToReply(LocalDateTime.now())).isEqualTo(1);
        // Second run: the notification already exists, so nothing new is sent.
        assertThat(service.remindSellersToReply(LocalDateTime.now())).isZero();

        ArgumentCaptor<Notification> sent = ArgumentCaptor.forClass(Notification.class);
        verify(notifications, times(1)).save(sent.capture());
        assertThat(sent.getValue().getUserId()).isEqualTo(seller);
        assertThat(sent.getValue().getReferenceId()).isEqualTo(booking);
        assertThat(sent.getValue().getNotificationType()).isEqualTo(OrderReminderService.REPLY);
        assertThat(sent.getValue().getMessage()).contains("Ola").contains("Skin fade");
    }

    @Test
    void sendReminderTellsPickupSellersToGetItReady() {
        UUID order = UUID.randomUUID(), seller = UUID.randomUUID();
        when(jdbc.queryForList(anyString(), any(Object[].class)))
                .thenReturn(List.of())
                .thenReturn(List.of(Map.of("id", order.toString(), "recipient", seller.toString(), "title", "Cake", "who", "Jan", "method", "PICKUP")));
        when(jdbc.queryForObject(anyString(), eq(Integer.class), any(Object[].class))).thenReturn(0);

        assertThat(service.remindSellersToSend(LocalDateTime.now())).isEqualTo(1);
        ArgumentCaptor<Notification> sent = ArgumentCaptor.forClass(Notification.class);
        verify(notifications).save(sent.capture());
        assertThat(sent.getValue().getTitle()).isEqualTo("Get Cake ready to collect");
    }
}
