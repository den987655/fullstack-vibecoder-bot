-- Миграция: Добавление колонки category в таблицу articles для точной фильтрации RAG-базы
alter table public.articles
add column if not exists category text not null default 'services';

comment on column public.articles.category is 'Категория статьи (doctors, prices, implantation, services, clinic)';

create index if not exists idx_articles_category on public.articles (category);

-- Автоматическая разметка существующих статей по категориям
update public.articles
set category = 'doctors'
where title like 'Врач %' or lower(title) like 'врач %';

update public.articles
set category = 'prices'
where lower(title) like '%прайс-лист%' or lower(title) like '%ориентировочные цены%';

update public.articles
set category = 'implantation'
where lower(title) like '%имплантация%' or lower(title) like '%синус-лифтинг%' or lower(title) like '%костная пластика%';

update public.articles
set category = 'clinic'
where lower(title) like '%адрес%' or lower(title) like '%контакты%' or lower(title) like '%гарантии%' or lower(title) like '%о клинике%';

-- Дроп предыдущей сигнатуры перед изменением возвращаемой таблицы
drop function if exists public.match_articles(extensions.vector, float, int);
drop function if exists public.match_articles;

-- Обновление RPC-функции match_articles с возвращением категории
create or replace function public.match_articles(
    query_embedding extensions.vector(768),
    match_threshold float default 0.60,
    match_count int default 3
)
returns table (
    id bigint,
    title character varying,
    content text,
    category text,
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
        a.category,
        round((1 - (a.embedding <=> query_embedding))::numeric, 4)::float as similarity
    from public.articles a
    where a.embedding is not null
      and 1 - (a.embedding <=> query_embedding) > match_threshold
    order by a.embedding <=> query_embedding
    limit match_count;
end;
$$;
