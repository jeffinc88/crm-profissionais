-- =====================================================================
-- CRM — 0009: página pública "Encontre um profissional" no site
-- (carvalholajes.com.br/profissionais/)
-- • Campos de vitrine no cadastro do profissional (site_*)
-- • Só aparece quem está publicado E tem data de autorização (LGPD)
-- • Só a equipe interna (gerencial/operacional) mexe nesses campos
-- • Função pública devolve SÓ os campos de vitrine — nunca Pix,
--   gratificação ou observações (ver ADR 0005: gratificação sigilosa)
-- • Registro de cliques no WhatsApp de cada profissional
-- • Bucket público para as fotos
-- Rodar depois da 0008. Pode rodar de novo.
-- =====================================================================

-- 1. Campos de vitrine
alter table public.crm_profissionais
  add column if not exists site_publicado     boolean not null default false,
  add column if not exists site_autorizado_em date,
  add column if not exists site_whatsapp      text,     -- só dígitos com DDD; vazio = usa o telefone do cadastro
  add column if not exists site_cidades       text[],   -- cidades onde atende; vazio = usa a cidade do cadastro
  add column if not exists site_frase         text,
  add column if not exists site_foto_url      text;

alter table public.crm_profissionais drop constraint if exists crm_prof_site_frase_chk;
alter table public.crm_profissionais add constraint crm_prof_site_frase_chk
  check (site_frase is null or length(site_frase) <= 140);

-- Publicar exige autorização registrada
alter table public.crm_profissionais drop constraint if exists crm_prof_site_autorizacao_chk;
alter table public.crm_profissionais add constraint crm_prof_site_autorizacao_chk
  check (not site_publicado or site_autorizado_em is not null);

-- 2. Só a equipe interna altera a vitrine (vendedor não publica ninguém)
create or replace function public.crm_prof_site_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.crm_is_interno() then
    if new.site_whatsapp is not null then
      new.site_whatsapp := nullif(regexp_replace(new.site_whatsapp, '\D', '', 'g'), '');
    end if;
    new.site_frase := nullif(trim(new.site_frase), '');
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.site_publicado or new.site_autorizado_em is not null or new.site_whatsapp is not null
       or new.site_cidades is not null or new.site_frase is not null or new.site_foto_url is not null then
      raise exception 'Só a gerência publica profissionais no site';
    end if;
  elsif (new.site_publicado, new.site_autorizado_em, new.site_whatsapp, new.site_cidades, new.site_frase, new.site_foto_url)
        is distinct from
        (old.site_publicado, old.site_autorizado_em, old.site_whatsapp, old.site_cidades, old.site_frase, old.site_foto_url) then
    raise exception 'Só a gerência publica profissionais no site';
  end if;
  return new;
end $$;
drop trigger if exists crm_prof_site_trg on public.crm_profissionais;
create trigger crm_prof_site_trg before insert or update on public.crm_profissionais
  for each row execute function public.crm_prof_site_guard();

-- 3. Lista pública. Ordem: mais obras fechadas nos últimos 12 meses primeiro
--    (a contagem em si não sai daqui — o visitante só vê a ordem).
drop function if exists public.crm_site_profissionais();
create or replace function public.crm_site_profissionais()
returns table (id uuid, nome text, profissao text, cidades text[], frase text, foto_url text, whatsapp text)
language sql stable security definer set search_path = public
as $$
  select p.id,
         coalesce(nullif(trim(p.apelido), ''), p.nome),
         coalesce(c.nome, 'Profissional'),
         coalesce(nullif(p.site_cidades, '{}'), case when p.cidade is null then '{}'::text[] else array[p.cidade] end),
         p.site_frase,
         p.site_foto_url,
         coalesce(p.site_whatsapp, regexp_replace(coalesce(p.telefone, ''), '\D', '', 'g'))
    from public.crm_profissionais p
    left join public.crm_categorias c on c.id = p.categoria_id
    left join lateral (
      select count(*) as n from public.crm_obras o
       where o.profissional_id = p.id
         and o.status in ('fechada', 'entregue')
         and coalesce(o.data_fechamento, o.data_entrega) > current_date - 365
    ) ob on true
   where p.ativo and p.site_publicado and p.site_autorizado_em is not null
   order by ob.n desc, p.site_autorizado_em, p.nome
$$;
revoke execute on function public.crm_site_profissionais() from public;
grant execute on function public.crm_site_profissionais() to anon, authenticated;

-- 4. Cliques no WhatsApp vindos do site
create table if not exists public.crm_site_cliques (
  id              bigserial primary key,
  profissional_id uuid not null references public.crm_profissionais(id) on delete cascade,
  clicado_em      timestamptz not null default now(),
  cidade_filtro   text
);
create index if not exists crm_site_cliques_prof_idx on public.crm_site_cliques (profissional_id, clicado_em desc);

alter table public.crm_site_cliques enable row level security;
drop policy if exists crm_site_cliques_select on public.crm_site_cliques;
create policy crm_site_cliques_select on public.crm_site_cliques for select to authenticated
  using (public.crm_is_interno() or public.crm_meu_profissional(profissional_id));
revoke all on public.crm_site_cliques from anon;
grant select on public.crm_site_cliques to authenticated;

create or replace function public.crm_site_clique(p_profissional uuid, p_cidade text default null)
returns boolean
language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.crm_profissionais
                  where id = p_profissional and ativo and site_publicado) then
    return false;
  end if;
  -- trava simples contra abuso: no máximo 2000 cliques por dia no total
  if (select count(*) from public.crm_site_cliques where clicado_em > now() - interval '24 hours') >= 2000 then
    return false;
  end if;
  insert into public.crm_site_cliques (profissional_id, cidade_filtro)
  values (p_profissional, nullif(left(trim(p_cidade), 80), ''));
  return true;
end $$;
revoke execute on function public.crm_site_clique(uuid, text) from public;
grant execute on function public.crm_site_clique(uuid, text) to anon, authenticated;

-- 5. Fotos (bucket público: a foto aparece no site; só a equipe interna envia)
insert into storage.buckets (id, name, public)
values ('crm-site-fotos', 'crm-site-fotos', true)
on conflict (id) do update set public = true;

drop policy if exists crm_site_fotos_insert on storage.objects;
create policy crm_site_fotos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'crm-site-fotos' and public.crm_is_interno());
drop policy if exists crm_site_fotos_update on storage.objects;
create policy crm_site_fotos_update on storage.objects for update to authenticated
  using (bucket_id = 'crm-site-fotos' and public.crm_is_interno());
drop policy if exists crm_site_fotos_delete on storage.objects;
create policy crm_site_fotos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'crm-site-fotos' and public.crm_is_interno());
