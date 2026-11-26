\set ON_ERROR_STOP 0
-- Rodar depois de 01..06. Testa a vitrine pública de profissionais (0009).

\echo '--- gerencial tenta publicar sem autorização (deve falhar)'
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update crm_profissionais set site_publicado = true where nome = 'Adriano Couto';

\echo '--- gerencial publica 3 profissionais com autorização'
update crm_profissionais set site_publicado = true, site_autorizado_em = current_date,
       site_whatsapp = '(16) 99999-0005', site_cidades = array['Restinga','Franca'],
       site_frase = '  Lajes e reformas há 15 anos  '
 where nome = 'Adriano Couto';
update crm_profissionais set site_publicado = true, site_autorizado_em = current_date
 where nome in ('Eng. Paula Rocha', 'Valdemar Neves');

update crm_profissionais set responsavel_id = '00000000-0000-0000-0000-0000000000c1' where nome = 'Zé Pedreiro';
\echo '--- vendedor tenta mexer na vitrine de alguém da carteira (deve falhar)'
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
update crm_profissionais set site_frase = 'teste' where nome = 'Zé Pedreiro';
\echo '--- vendedor edita outro campo normalmente (deve passar)'
update crm_profissionais set observacoes = 'ok' where nome = 'Zé Pedreiro';

\echo '--- visitante anônimo: lista pública (só campos de vitrine)'
reset request.jwt.claim.sub; set role anon;
select nome, profissao, cidades, frase, whatsapp, foto_url is null as sem_foto from crm_site_profissionais();

\echo '--- anônimo NÃO lê a tabela nem os cliques (devem falhar)'
select chave_pix from crm_profissionais limit 1;
select * from crm_site_cliques;

\echo '--- anônimo registra clique (publicado = true, não publicado = false)'
select crm_site_clique((select id from crm_site_profissionais() limit 1), 'Franca') as publicado;
reset role;
select crm_site_clique((select id from crm_profissionais where not site_publicado limit 1)) as nao_publicado;

\echo '--- gerencial vê os cliques'
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select count(*) as cliques from crm_site_cliques;
reset role; reset request.jwt.claim.sub;

-- ===== 0010: selo =====
\echo '--- selo: auto (pela regra de 3 obras), sempre e nunca'
update crm_profissionais set site_selo = 'sempre' where nome = 'Valdemar Neves';
update crm_profissionais set site_selo = 'nunca' where nome = 'Eng. Paula Rocha';
set role anon;
select nome, selo from crm_site_profissionais();
reset role;
\echo '--- vendedor tenta mudar selo (deve falhar)'
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
update crm_profissionais set site_selo = 'sempre' where nome = 'Zé Pedreiro';
\echo '--- anônimo não chama a contagem (deve falhar)'
reset role; reset request.jwt.claim.sub; set role anon;
select crm_obras_12m((select id from crm_profissionais limit 1));
reset role;
