-- Seed data for local development and testing
INSERT INTO public.clients (id, user_telegram_id, first_name, last_name, last_message_at)
OVERRIDING SYSTEM VALUE
VALUES 
  (15, '469728566', 'Denis', '', now()),
  (20, '1477497956', 'Vita', 'Semenova', now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.messages (id, author, body, messanger_user_id, messenger_type, client_id)
OVERRIDING SYSTEM VALUE
VALUES 
  (1, 'user', '/start', '469728566', 'telegram', 15),
  (2, 'bot', 'Привет! Напиши мне сумму и код валюты.', '469728566', 'telegram', 15)
ON CONFLICT (id) DO NOTHING;
