-- Миграция: Добавление векторной колонки embedding и векторного поиска в таблицу articles
-- Для RAG-системы Telegram-бота на базе Google Gemini (text-embedding-004, 768 измерений)

-- 1. Активация расширения pgvector в схеме extensions
create extension if not exists vector with schema extensions;

-- 2. Добавление векторной колонки для хранения эмбеддинга статьи
alter table public.articles
add column if not exists embedding extensions.vector(768);

comment on column public.articles.embedding is 'Векторное представление текста статьи (Gemini text-embedding-004, 768 измерений)';

-- 3. HNSW индекс для быстрого приближенного поиска по косинусному расстоянию (<=>)
create index if not exists idx_articles_embedding_hnsw
on public.articles using hnsw (embedding extensions.vector_cosine_ops)
with (m = 16, ef_construction = 64);

-- 4. Хранимая функция (RPC) для поиска релевантных статей по вектору запроса
create or replace function public.match_articles(
    query_embedding extensions.vector(768),
    match_threshold float default 0.60,
    match_count int default 3
)
returns table (
    id bigint,
    title character varying,
    content text,
    similarity float
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
begin
    return query
    select
        a.id,
        a.title,
        a.content,
        round((1 - (a.embedding <=> query_embedding))::numeric, 4)::float as similarity
    from public.articles a
    where a.embedding is not null
      and 1 - (a.embedding <=> query_embedding) > match_threshold
    order by a.embedding <=> query_embedding
    limit match_count;
end;
$$;

comment on function public.match_articles is 'Поиск статей по косинусной близости векторов для RAG бота';
