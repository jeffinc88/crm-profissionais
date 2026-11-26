-- =====================================================================
-- CRM — 0010: selo "Recomendado pela fábrica" na página de profissionais
-- • Regra automática: 3 ou mais obras fechadas/entregues nos últimos 12 meses
-- • site_selo: 'auto' (regra), 'sempre' (gerência dá o selo), 'nunca' (gerência tira)
-- • crm_site_profissionais passa a devolver "selo" (sim/não) — nunca a contagem
-- Rodar depois da 0009. Pode rodar de novo.
-- =====================================================================

alter table public.crm_profissionais
  add column if not exists site_selo text not null default 'auto';
alter table public.crm_profissionais drop constraint if exists crm_prof_site_selo_chk;
alter table public.crm_profissionais add constraint crm_prof_site_selo_chk
  check (site_selo in ('auto', 'sempre', 'nunca'));

-- Obras que contam para o selo (mesma regra usada no site e no CRM)
create or replace function public.crm_obras_12m(p_profissional uuid)
returns integer language sql stable security definer set search_path = public
as $$
  select count(*)::int from public.crm_obras o
   where o.profissional_id = p_profissional
     and o.status in ('fechada', 'entregue')
     and coalesce(o.data_fechamento, o.data_entrega) > current_date - 365
$$;
revoke execute on function public.crm_obras_12m(uuid) from public, anon;
grant execute on function public.crm_obras_12m(uuid) to authenticated;

-- Guarda da vitrine passa a cobrir também o selo (só a equipe interna mexe)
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
       or new.site_cidades is not null or new.site_frase is not null or new.site_foto_url is not null
       or new.site_selo <> 'auto' then
      raise exception 'Só a gerência publica profissionais no site';
    end if;
  elsif (new.site_publicado, new.site_autorizado_em, new.site_whatsapp, new.site_cidades, new.site_frase, new.site_foto_url, new.site_selo)
        is distinct from
        (old.site_publicado, old.site_autorizado_em, old.site_whatsapp, old.site_cidades, old.site_frase, old.site_foto_url, old.site_selo) then
    raise exception 'Só a gerência publica profissionais no site';
  end if;
  return new;
end $$;

-- Lista pública: agora com "selo". Quem tem selo aparece primeiro.
drop function if exists public.crm_site_profissionais();
create or replace function public.crm_site_profissionais()
returns table (id uuid, nome text, profissao text, cidades text[], frase text, foto_url text, whatsapp text, selo boolean)
language sql stable security definer set search_path = public
as $$
  select x.id, x.nome, x.profissao, x.cidades, x.frase, x.foto_url, x.whatsapp, x.selo
    from (
      select p.id,
             coalesce(nullif(trim(p.apelido), ''), p.nome) as nome,
             coalesce(c.nome, 'Profissional') as profissao,
             coalesce(nullif(p.site_cidades, '{}'), case when p.cidade is null then '{}'::text[] else array[p.cidade] end) as cidades,
             p.site_frase as frase,
             p.site_foto_url as foto_url,
             coalesce(p.site_whatsapp, regexp_replace(coalesce(p.telefone, ''), '\D', '', 'g')) as whatsapp,
             case p.site_selo when 'sempre' then true when 'nunca' then false
                  else public.crm_obras_12m(p.id) >= 3 end as selo,
             public.crm_obras_12m(p.id) as n,
             p.site_autorizado_em
        from public.crm_profissionais p
        left join public.crm_categorias c on c.id = p.categoria_id
       where p.ativo and p.site_publicado and p.site_autorizado_em is not null
    ) x
   order by x.selo desc, x.n desc, x.site_autorizado_em, x.nome
$$;
revoke execute on function public.crm_site_profissionais() from public;
grant execute on function public.crm_site_profissionais() to anon, authenticated;
