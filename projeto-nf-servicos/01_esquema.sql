-- =====================================================================
-- Sistema de Notas Fiscais de Serviços — IGESDF
-- Esquema do banco (Supabase / PostgreSQL). Gerado a partir do Code.gs.
-- Pode ser rodado de novo sem estragar nada (só cria o que falta).
-- =====================================================================

create table if not exists impostos (
  id text primary key,
  nome text,
  sigla text,
  aliquota_padrao numeric,
  tipo_calculo text,
  base_padrao text,
  retido text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
create unique index if not exists un_impostos_sigla on impostos(lower(sigla));

create table if not exists fornecedores (
  id text primary key,
  cnpj text,
  razao_social text,
  nome_fantasia text,
  cod_mv numeric,
  endereco text,
  contatos text,
  banco text,
  agencia text,
  conta text,
  cprb text,
  simples text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
create index if not exists ix_fornecedores_cnpj on fornecedores(lower(cnpj));   -- v2.4: o CNPJ pode se repetir (só alerta)

create table if not exists servicos (
  id text primary key,
  codigo text,
  descricao text,
  tipo text,
  aliquota_iss numeric,
  aliquota_irrf numeric,
  aliquota_inss numeric,
  aliquota_csrf numeric,
  pendencia text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);

create table if not exists oficinas (
  id text primary key,
  codigo text,
  nome text,
  descricao text,
  servico_id text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
create unique index if not exists un_oficinas_codigo on oficinas(lower(codigo));

create table if not exists oficina_servicos (
  id text primary key,
  oficina_id text,
  servico_id text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_oficina_servicos_oficina_id') then alter table oficina_servicos add constraint fk_oficina_servicos_oficina_id foreign key (oficina_id) references oficinas(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_oficina_servicos_oficina_id on oficina_servicos(oficina_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_oficina_servicos_servico_id') then alter table oficina_servicos add constraint fk_oficina_servicos_servico_id foreign key (servico_id) references servicos(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_oficina_servicos_servico_id on oficina_servicos(servico_id);

create table if not exists centros_custo (
  id text primary key,
  codigo text,
  descricao text,
  centro_pai_id text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_centros_custo_centro_pai_id') then alter table centros_custo add constraint fk_centros_custo_centro_pai_id foreign key (centro_pai_id) references centros_custo(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_centros_custo_centro_pai_id on centros_custo(centro_pai_id);

create table if not exists colaboradores (
  id text primary key,
  nome text,
  usuario_id text,
  aviso_visto_seq numeric,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
create unique index if not exists un_colaboradores_nome on colaboradores(lower(nome));

create table if not exists usuarios (
  id text primary key,
  nome text,
  email text,
  senha_hash text,
  sal text,
  perfil text,
  trocar_senha text,
  ultimo_acesso text,
  alerta_dias text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
create unique index if not exists un_usuarios_email on usuarios(lower(email));

create table if not exists contratos (
  id text primary key,
  numero text,
  fornecedor_id text,
  objeto text,
  vigencia_inicio date,
  vigencia_fim date,
  valor numeric,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_contratos_fornecedor_id') then alter table contratos add constraint fk_contratos_fornecedor_id foreign key (fornecedor_id) references fornecedores(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_contratos_fornecedor_id on contratos(fornecedor_id);

create table if not exists fornecedor_servicos (
  id text primary key,
  fornecedor_id text,
  servico_id text,
  oficina_id text,
  contrato_id text,
  cprb text,
  rotulo text,
  pendencia text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_fornecedor_servicos_fornecedor_id') then alter table fornecedor_servicos add constraint fk_fornecedor_servicos_fornecedor_id foreign key (fornecedor_id) references fornecedores(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_fornecedor_servicos_fornecedor_id on fornecedor_servicos(fornecedor_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_fornecedor_servicos_servico_id') then alter table fornecedor_servicos add constraint fk_fornecedor_servicos_servico_id foreign key (servico_id) references servicos(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_fornecedor_servicos_servico_id on fornecedor_servicos(servico_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_fornecedor_servicos_oficina_id') then alter table fornecedor_servicos add constraint fk_fornecedor_servicos_oficina_id foreign key (oficina_id) references oficinas(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_fornecedor_servicos_oficina_id on fornecedor_servicos(oficina_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_fornecedor_servicos_contrato_id') then alter table fornecedor_servicos add constraint fk_fornecedor_servicos_contrato_id foreign key (contrato_id) references contratos(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_fornecedor_servicos_contrato_id on fornecedor_servicos(contrato_id);

create table if not exists fornecedor_impostos (
  id text primary key,
  fornecedor_id text,
  imposto_id text,
  aliquota numeric,
  tipo_base text,
  percentual_base numeric,
  valor_base_fixa numeric,
  valor_minimo_retencao numeric,
  regra_calculo text,
  vigencia_inicio date,
  vigencia_fim date,
  imposto_deduzido_id text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_fornecedor_impostos_fornecedor_id') then alter table fornecedor_impostos add constraint fk_fornecedor_impostos_fornecedor_id foreign key (fornecedor_id) references fornecedores(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_fornecedor_impostos_fornecedor_id on fornecedor_impostos(fornecedor_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_fornecedor_impostos_imposto_id') then alter table fornecedor_impostos add constraint fk_fornecedor_impostos_imposto_id foreign key (imposto_id) references impostos(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_fornecedor_impostos_imposto_id on fornecedor_impostos(imposto_id);

create table if not exists diario (
  id text primary key,
  processo_sei text,
  data date,
  fornecedor_id text,
  colaborador_id text,
  situacao text,
  atribuido_em text,
  atribuido_seq numeric,
  atribuido_por text,
  rateio_id text,
  rateio_parte numeric,
  rateio_total numeric,
  numero_nf text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_diario_fornecedor_id') then alter table diario add constraint fk_diario_fornecedor_id foreign key (fornecedor_id) references fornecedores(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_diario_fornecedor_id on diario(fornecedor_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_diario_colaborador_id') then alter table diario add constraint fk_diario_colaborador_id foreign key (colaborador_id) references colaboradores(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_diario_colaborador_id on diario(colaborador_id);

create table if not exists notas_fiscais (
  id text primary key,
  processo_sei text,
  numero_nf text,
  fornecedor_id text,
  fornecedor_servico_id text,
  servico_id text,
  contrato text,
  oficina_id text,
  centro_custo_id text,
  competencia text,
  data_emissao date,
  data_atesto date,
  vencimento date,
  valor_bruto numeric,
  deducoes_inss numeric,
  total_retencoes numeric,
  valor_liquido numeric,
  situacao text,
  historico_mv text,
  observacoes text,
  chegou_em_atraso text,
  data_chegada date,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_notas_fiscais_fornecedor_id') then alter table notas_fiscais add constraint fk_notas_fiscais_fornecedor_id foreign key (fornecedor_id) references fornecedores(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_notas_fiscais_fornecedor_id on notas_fiscais(fornecedor_id);
create index if not exists ix_notas_fiscais_fornecedor_servico_id on notas_fiscais(fornecedor_servico_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_notas_fiscais_servico_id') then alter table notas_fiscais add constraint fk_notas_fiscais_servico_id foreign key (servico_id) references servicos(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_notas_fiscais_servico_id on notas_fiscais(servico_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_notas_fiscais_oficina_id') then alter table notas_fiscais add constraint fk_notas_fiscais_oficina_id foreign key (oficina_id) references oficinas(id) deferrable initially deferred; end if; end $$;
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_oficinas_servico_id') then alter table oficinas add constraint fk_oficinas_servico_id foreign key (servico_id) references servicos(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_oficinas_servico_id on oficinas(servico_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_colaboradores_usuario_id') then alter table colaboradores add constraint fk_colaboradores_usuario_id foreign key (usuario_id) references usuarios(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_colaboradores_usuario_id on colaboradores(usuario_id);
create index if not exists ix_notas_fiscais_oficina_id on notas_fiscais(oficina_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_notas_fiscais_centro_custo_id') then alter table notas_fiscais add constraint fk_notas_fiscais_centro_custo_id foreign key (centro_custo_id) references centros_custo(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_notas_fiscais_centro_custo_id on notas_fiscais(centro_custo_id);

create table if not exists nota_impostos (
  id text primary key,
  nota_id text,
  imposto_id text,
  base_calculo numeric,
  aliquota numeric,
  valor_imposto numeric,
  origem_base text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_nota_impostos_nota_id') then alter table nota_impostos add constraint fk_nota_impostos_nota_id foreign key (nota_id) references notas_fiscais(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_nota_impostos_nota_id on nota_impostos(nota_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_nota_impostos_imposto_id') then alter table nota_impostos add constraint fk_nota_impostos_imposto_id foreign key (imposto_id) references impostos(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_nota_impostos_imposto_id on nota_impostos(imposto_id);

create sequence if not exists seq_historico;
create table if not exists historico (
  id text primary key default 'HIS-' || lpad(nextval('seq_historico')::text, 5, '0'),
  data_hora text,
  tabela text,
  registro_id text,
  acao text,
  antes text,
  depois text,
  usuario text
);

create sequence if not exists seq_logs;
create table if not exists logs (
  id text primary key default 'LOG-' || lpad(nextval('seq_logs')::text, 5, '0'),
  data_hora text,
  nivel text,
  usuario text,
  evento text,
  detalhe text
);

-- índices extras para as telas mais usadas
create index if not exists ix_notas_fiscais_situacao on notas_fiscais(situacao);
create index if not exists ix_notas_fiscais_competencia on notas_fiscais(competencia);
create index if not exists ix_diario_data on diario(data);
create index if not exists ix_historico_registro on historico(tabela, registro_id);

-- ---------------------------------------------------------------------
-- Mapa de processos (versão 1.9)
-- ---------------------------------------------------------------------
create table if not exists etiquetas_sei (
  id text primary key,
  nome text,
  descricao text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
create unique index if not exists un_etiquetas_sei_nome on etiquetas_sei(lower(nome));

create table if not exists tipos_processo (
  id text primary key, nome text, status text, criado_em text, criado_por text, atualizado_em text, atualizado_por text
);
create unique index if not exists un_tipos_processo_nome on tipos_processo(lower(nome));

create table if not exists unidades_sei (
  id text primary key, nome text, descricao text, status text, criado_em text, criado_por text, atualizado_em text, atualizado_por text
);
create unique index if not exists un_unidades_sei_nome on unidades_sei(lower(nome));

create table if not exists fases_processo (
  id text primary key, nome text, grupo text, ordem numeric, status text, criado_em text, criado_por text, atualizado_em text, atualizado_por text
);
create unique index if not exists un_fases_processo_nome on fases_processo(lower(nome));

create table if not exists mapa_processos (
  id text primary key,
  numero_sei text,
  assunto text,
  etiqueta_id text,
  tipo_id text,
  unidade_id text,
  fase_id text,
  prioridade text,
  data_recebimento date,
  prazo date,
  sem_prazo text,
  responsavel_id text,
  palavra_chave text,
  data_conclusao date,
  observacao text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
create unique index if not exists un_mapa_processos_numero_sei on mapa_processos(lower(numero_sei));
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_processos_etiqueta_id') then alter table mapa_processos add constraint fk_mapa_processos_etiqueta_id foreign key (etiqueta_id) references etiquetas_sei(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_processos_etiqueta_id on mapa_processos(etiqueta_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_processos_responsavel_id') then alter table mapa_processos add constraint fk_mapa_processos_responsavel_id foreign key (responsavel_id) references usuarios(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_processos_responsavel_id on mapa_processos(responsavel_id);
create index if not exists ix_mapa_processos_prazo on mapa_processos(prazo);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_processos_tipo_id') then alter table mapa_processos add constraint fk_mapa_processos_tipo_id foreign key (tipo_id) references tipos_processo(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_processos_tipo_id on mapa_processos(tipo_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_processos_unidade_id') then alter table mapa_processos add constraint fk_mapa_processos_unidade_id foreign key (unidade_id) references unidades_sei(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_processos_unidade_id on mapa_processos(unidade_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_processos_fase_id') then alter table mapa_processos add constraint fk_mapa_processos_fase_id foreign key (fase_id) references fases_processo(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_processos_fase_id on mapa_processos(fase_id);

-- Fases iniciais. Os usuários renomeiam, inativam ou criam outras no próprio sistema.
insert into fases_processo (id, nome, grupo, ordem, status, criado_em, criado_por, atualizado_em, atualizado_por)
select v.id, v.nome, v.grupo, v.ordem, 'ATIVO', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'instalacao',
       to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'instalacao'
from (values
  ('FAP-00001', 'Em análise', 'EM_CURSO', 1),
  ('FAP-00002', 'Aguardando manifestação de outra unidade', 'EM_CURSO', 2),
  ('FAP-00003', 'Suspenso', 'SUSPENSO', 3),
  ('FAP-00004', 'Concluído', 'ENCERRADO', 4)
) as v(id, nome, grupo, ordem)
on conflict do nothing;

-- Tipos de processo da planilha.
insert into tipos_processo (id, nome, status, criado_em, criado_por, atualizado_em, atualizado_por)
select 'TPP-' || lpad(v.n::text, 5, '0'), v.nome, 'ATIVO', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06',
       to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS'), 'migracao 06'
from (values (1, 'Gerencial'), (2, 'Comunicação'), (3, 'Modelo de Documentação')) as v(n, nome)
on conflict do nothing;

create table if not exists mapa_acompanhantes (
  id text primary key,
  processo_id text,
  usuario_id text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_acompanhantes_processo_id') then alter table mapa_acompanhantes add constraint fk_mapa_acompanhantes_processo_id foreign key (processo_id) references mapa_processos(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_acompanhantes_processo_id on mapa_acompanhantes(processo_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_acompanhantes_usuario_id') then alter table mapa_acompanhantes add constraint fk_mapa_acompanhantes_usuario_id foreign key (usuario_id) references usuarios(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_acompanhantes_usuario_id on mapa_acompanhantes(usuario_id);

-- Controle dos alertas: o que cada usuário já viu (popup) e já recebeu (aviso no computador).
create table if not exists mapa_avisos (
  id text primary key,
  processo_id text,
  usuario_id text,
  faixa_vista numeric,
  prazo_visto date,
  visto_em text,
  faixa_push numeric,
  prazo_push date,
  push_em text,
  status text,
  criado_em text,
  criado_por text,
  atualizado_em text,
  atualizado_por text
);
create unique index if not exists un_mapa_avisos_processo_usuario on mapa_avisos(processo_id, usuario_id);
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_avisos_processo_id') then alter table mapa_avisos add constraint fk_mapa_avisos_processo_id foreign key (processo_id) references mapa_processos(id) deferrable initially deferred; end if; end $$;
do $$ begin if not exists (select 1 from pg_constraint where conname='fk_mapa_avisos_usuario_id') then alter table mapa_avisos add constraint fk_mapa_avisos_usuario_id foreign key (usuario_id) references usuarios(id) deferrable initially deferred; end if; end $$;
create index if not exists ix_mapa_avisos_usuario_id on mapa_avisos(usuario_id);

-- ---------------------------------------------------------------------
-- Tabelas de apoio do sistema
-- ---------------------------------------------------------------------
create table if not exists config (chave text primary key, valor text not null);
create table if not exists versoes (tabela text primary key, versao bigint not null default 0);
create table if not exists tentativas (email_hash text primary key, falhas int not null default 0, expira_em timestamptz not null);
create table if not exists sessoes_revogadas (jti text primary key, expira_em timestamptz not null);
create table if not exists uso (dia text primary key, pedidos bigint not null default 0, ms_total bigint not null default 0, ms_max bigint not null default 0, erros bigint not null default 0);
create table if not exists uso_acao (dia text not null, acao text not null, pedidos bigint not null default 0, ms_total bigint not null default 0, erros bigint not null default 0, primary key (dia, acao));
create table if not exists presenca (usuario_id text primary key, em text not null);
insert into versoes(tabela) select unnest(array['IMPOSTOS','FORNECEDORES','SERVICOS','OFICINAS','OFICINA_SERVICOS','CENTROS_CUSTO','COLABORADORES','USUARIOS','CONTRATOS','FORNECEDOR_SERVICOS','FORNECEDOR_IMPOSTOS','DIARIO','NOTAS_FISCAIS','NOTA_IMPOSTOS','ETIQUETAS_SEI','TIPOS_PROCESSO','UNIDADES_SEI','FASES_PROCESSO','MAPA_PROCESSOS','MAPA_ACOMPANHANTES','MAPA_AVISOS']) on conflict do nothing;

-- Chave de instalação: serve uma vez só, para criar o primeiro administrador.
insert into config(chave, valor) values ('chave_instalacao', md5(random()::text || clock_timestamp()::text || random()::text)) on conflict do nothing;

-- Dados iniciais: os 7 impostos
insert into impostos (id, nome, sigla, tipo_calculo, base_padrao, retido, status, criado_em, criado_por, atualizado_em, atualizado_por)
select v.id, v.nome, v.sigla, 'PERCENTUAL', 'BRUTO', 'SIM', 'ATIVO', to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM-DD HH24:MI:SS'), 'instalacao', to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM-DD HH24:MI:SS'), 'instalacao'
from (values
  ('IMP-00001','Contribuição previdenciária (INSS)','INSS'),
  ('IMP-00002','Imposto sobre Serviços (ISS)','ISS'),
  ('IMP-00003','Imposto de Renda Retido na Fonte (IRRF)','IRRF'),
  ('IMP-00004','Contribuições sociais retidas (CSRF: PIS, COFINS e CSLL)','CSRF'),
  ('IMP-00005','Contribuição para o PIS/Pasep (PIS)','PIS'),
  ('IMP-00006','Contribuição para o Financiamento da Seguridade Social (COFINS)','COFINS'),
  ('IMP-00007','Contribuição Social sobre o Lucro Líquido (CSLL)','CSLL')
) as v(id, nome, sigla)
where not exists (select 1 from impostos);

-- ---------------------------------------------------------------------
-- Segurança: ninguém de fora lê ou grava nas tabelas direto.
-- Só a função do sistema (que usa a chave de serviço) acessa o banco.
-- ---------------------------------------------------------------------
alter table impostos enable row level security;
alter table fornecedores enable row level security;
alter table servicos enable row level security;
alter table oficinas enable row level security;
alter table oficina_servicos enable row level security;
alter table centros_custo enable row level security;
alter table colaboradores enable row level security;
alter table usuarios enable row level security;
alter table contratos enable row level security;
alter table fornecedor_servicos enable row level security;
alter table fornecedor_impostos enable row level security;
alter table diario enable row level security;
alter table notas_fiscais enable row level security;
alter table nota_impostos enable row level security;
alter table historico enable row level security;
alter table logs enable row level security;
alter table config enable row level security;
alter table etiquetas_sei enable row level security;
alter table tipos_processo enable row level security;
alter table unidades_sei enable row level security;
alter table fases_processo enable row level security;
alter table mapa_processos enable row level security;
alter table mapa_acompanhantes enable row level security;
alter table mapa_avisos enable row level security;
alter table versoes enable row level security;
alter table tentativas enable row level security;
alter table sessoes_revogadas enable row level security;
alter table uso enable row level security;
alter table uso_acao enable row level security;
alter table presenca enable row level security;

-- Tira qualquer acesso direto de quem usa só a chave pública do Supabase (as funções "anon" e "authenticated").
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon';
    execute 'revoke all on all sequences in schema public from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema public from authenticated';
    execute 'revoke all on all sequences in schema public from authenticated';
  end if;
end $$;

-- Mostra a chave de instalação (copie o valor da coluna "valor").
select valor as chave_de_instalacao from config where chave = 'chave_instalacao';
