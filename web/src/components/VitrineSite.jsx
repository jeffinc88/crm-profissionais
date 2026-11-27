import { useState } from 'react'
import { supabase, q } from '../supabase'
import { useCarregar, Modal, Erro, useEnvio } from './ui'
import { useSessao } from '../App'
import { dataBR, linkWhats, formataTelefone } from '../util'

// Página pública: carvalholajes.com.br/profissionais/ (migração 0009)
export const CIDADES_SITE = [
  'Franca', 'Batatais', 'Brodowski', 'Buritizal', 'Capetinga', 'Cássia', 'Claraval', 'Cristais Paulista',
  'Delfinópolis', 'Guará', 'Ibiraci', 'Itirapuã', 'Ituverava', 'Nuporanga', 'Orlândia', 'Patrocínio Paulista',
  'Pedregulho', 'Restinga', 'Ribeirão Corrente', 'Rifaina', 'Sales Oliveira', 'São José da Bela Vista',
  'São Sebastião do Paraíso', 'São Tomás de Aquino',
]
export const OBRAS_SELO = 3 // mesma regra da migração 0010
const URL_PAGINA = 'https://carvalholajes.com.br/profissionais/'
const CAMPOS = 'id, nome, apelido, telefone, cidade, site_publicado, site_autorizado_em, site_whatsapp, site_cidades, site_frase, site_foto_url, site_selo'

// Mensagem padrão para pedir autorização (não fala de gratificação — ADR 0005)
export function mensagemAutorizacao(nome = '') {
  const primeiro = nome.split(' ').find((x) => !/^(eng|arq)\.?$/i.test(x)) || ''
  return `Fala ${primeiro}! Aqui é da Carvalho Pré-Moldados. Estamos montando no nosso site uma página para quem procura profissional de obra na região, e queremos colocar você lá: nome, profissão, cidades onde atende e o seu WhatsApp, para os clientes falarem direto com você. Não custa nada. Posso colocar? Se quiser, manda também uma foto sua e uma frase curta sobre o seu trabalho (tipo: "Construção e reforma há 15 anos").`
}

function iniciais(nome = '') {
  const p = nome.trim().split(/\s+/).filter((x) => !/^(eng|arq)\.?$/i.test(x))
  return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase()
}

export function Avatar({ nome, foto, tam = 56 }) {
  const est = { width: tam, height: tam, borderRadius: '50%', flex: 'none', objectFit: 'cover' }
  if (foto) return <img src={foto} alt="" style={est} />
  return (
    <div style={{ ...est, display: 'grid', placeItems: 'center', background: '#193769', color: '#fff', fontWeight: 700, fontSize: tam * 0.36 }}>
      {iniciais(nome)}
    </div>
  )
}

// Cartão na ficha do profissional
export default function VitrineSite({ profissionalId }) {
  const { interno } = useSessao()
  const [editando, setEditando] = useState(false)
  const { data, recarregar } = useCarregar(async () => {
    const [p, cliques, obras12m] = await Promise.all([
      q(supabase.from('crm_profissionais').select(CAMPOS).eq('id', profissionalId).single()),
      q(supabase.from('crm_site_cliques').select('clicado_em').eq('profissional_id', profissionalId)
        .gte('clicado_em', new Date(Date.now() - 90 * 864e5).toISOString())),
      q(supabase.rpc('crm_obras_12m', { p_profissional: profissionalId })),
    ])
    return { p, cliques, obras12m }
  }, [profissionalId])
  if (!data) return null
  const { p, cliques, obras12m } = data
  const temSelo = p.site_selo === 'sempre' || (p.site_selo !== 'nunca' && obras12m >= OBRAS_SELO)
  const mes = cliques.filter((c) => new Date(c.clicado_em) >= new Date(new Date().getFullYear(), new Date().getMonth(), 1)).length
  const nomeSite = p.apelido || p.nome
  const cidades = p.site_cidades?.length ? p.site_cidades : (p.cidade ? [p.cidade] : [])

  return (
    <div className="card small" style={{ marginBottom: 16 }}>
      <div className="row between" style={{ marginBottom: 8 }}>
        <div className="row" style={{ gap: 8 }}>
          <b>Aparecer no site</b>
          {p.site_publicado
            ? <span className="badge ok">Publicado</span>
            : <span className="badge">{p.site_autorizado_em ? 'Autorizado, não publicado' : 'Não aparece'}</span>}
          {p.site_publicado && (temSelo
            ? <span className="badge warn">★ Selo Recomendado{p.site_selo === 'sempre' ? ' (manual)' : ''}</span>
            : <span className="badge">{p.site_selo === 'nunca' ? 'Selo bloqueado' : `Sem selo · ${obras12m}/${OBRAS_SELO} obras em 12 meses`}</span>)}
        </div>
        {interno && <button className="btn sm" onClick={() => setEditando(true)}>{p.site_publicado ? 'Editar vitrine' : 'Configurar'}</button>}
      </div>
      {p.site_publicado || p.site_autorizado_em ? (
        <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
          <Avatar nome={nomeSite} foto={p.site_foto_url} tam={48} />
          <div style={{ flex: 1 }}>
            <div><b>{nomeSite}</b> · {cidades.join(', ') || 'sem cidade'}</div>
            {p.site_frase && <div className="muted">“{p.site_frase}”</div>}
            <div className="muted">Autorizou em {dataBR(p.site_autorizado_em)} · WhatsApp no site: {formataTelefone(p.site_whatsapp || p.telefone)}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <b style={{ fontSize: '1.3rem' }}>{mes}</b><div className="muted">contatos pelo site<br />este mês ({cliques.length} em 90 dias)</div>
          </div>
        </div>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          Este profissional não aparece em {URL_PAGINA.replace('https://', '')}. Para aparecer, ele precisa autorizar.
        </p>
      )}
      {editando && <VitrineModal p={p} obras12m={obras12m} onClose={() => setEditando(false)} onDone={recarregar} />}
    </div>
  )
}

// Reduz a foto para 400 px (JPEG) antes de enviar
async function reduzirFoto(arquivo) {
  const img = await createImageBitmap(arquivo)
  const lado = Math.min(img.width, img.height)
  const c = document.createElement('canvas')
  c.width = c.height = 400
  c.getContext('2d').drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, 400, 400)
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85))
}

function VitrineModal({ p, obras12m, onClose, onDone }) {
  const [f, setF] = useState({
    site_publicado: p.site_publicado,
    site_autorizado_em: p.site_autorizado_em || '',
    site_whatsapp: p.site_whatsapp || '',
    site_cidades: p.site_cidades?.length ? p.site_cidades : (CIDADES_SITE.includes(p.cidade) ? [p.cidade] : []),
    site_frase: p.site_frase || '',
    site_foto_url: p.site_foto_url || '',
    site_selo: p.site_selo || 'auto',
  })
  const [enviandoFoto, setEnviandoFoto] = useState(false)
  const { ocupado, erro, enviar, setErro } = useEnvio()
  const nomeSite = p.apelido || p.nome
  const msgAutorizacao = mensagemAutorizacao(nomeSite)

  const alternaCidade = (c) => setF({ ...f, site_cidades: f.site_cidades.includes(c) ? f.site_cidades.filter((x) => x !== c) : [...f.site_cidades, c] })

  const enviarFoto = async (e) => {
    const arq = e.target.files?.[0]
    if (!arq) return
    setEnviandoFoto(true); setErro('')
    try {
      const blob = await reduzirFoto(arq)
      const caminho = `${p.id}/${Date.now()}.jpg`
      const { error } = await supabase.storage.from('crm-site-fotos').upload(caminho, blob, { contentType: 'image/jpeg', upsert: true })
      if (error) throw error
      setF((x) => ({ ...x, site_foto_url: supabase.storage.from('crm-site-fotos').getPublicUrl(caminho).data.publicUrl }))
    } catch (err) {
      setErro('Não foi possível enviar a foto: ' + err.message)
    } finally {
      setEnviandoFoto(false); e.target.value = ''
    }
  }

  const salvar = (e) => {
    e.preventDefault()
    if (f.site_publicado && !f.site_autorizado_em) { setErro('Para publicar, informe a data em que ele autorizou.'); return }
    if (f.site_publicado && !f.site_cidades.length) { setErro('Escolha pelo menos uma cidade.'); return }
    enviar(async () => {
      await q(supabase.from('crm_profissionais').update({
        site_publicado: f.site_publicado,
        site_autorizado_em: f.site_autorizado_em || null,
        site_whatsapp: f.site_whatsapp.replace(/\D/g, '') || null,
        site_cidades: f.site_cidades.length ? f.site_cidades : null,
        site_frase: f.site_frase.trim() || null,
        site_foto_url: f.site_foto_url || null,
        site_selo: f.site_selo,
      }).eq('id', p.id))
      onDone?.(); onClose()
    })
  }

  return (
    <Modal titulo={`Aparecer no site — ${nomeSite}`} onClose={onClose} wide>
      <form className="stack" onSubmit={salvar}>
        <Erro msg={erro} />
        {!f.site_autorizado_em && (
          <div className="alert info small">
            Só publique depois que ele autorizar (a mensagem fica no WhatsApp como registro).{' '}
            {linkWhats(p.telefone, msgAutorizacao) && <a href={linkWhats(p.telefone, msgAutorizacao)} target="_blank" rel="noreferrer"><b>Pedir autorização pelo WhatsApp</b></a>}
          </div>
        )}
        <div className="row" style={{ gap: 14, alignItems: 'center' }}>
          <Avatar nome={nomeSite} foto={f.site_foto_url} tam={72} />
          <div className="stack" style={{ gap: 6 }}>
            <label className="btn sm" style={{ cursor: 'pointer' }}>
              {enviandoFoto ? 'Enviando…' : f.site_foto_url ? 'Trocar foto' : 'Enviar foto (opcional)'}
              <input type="file" accept="image/*" onChange={enviarFoto} style={{ display: 'none' }} disabled={enviandoFoto} />
            </label>
            {f.site_foto_url && <button type="button" className="btn ghost sm" onClick={() => setF({ ...f, site_foto_url: '' })}>Tirar foto (usar iniciais)</button>}
          </div>
        </div>
        <div className="grid2">
          <label>Autorizou em<input type="date" value={f.site_autorizado_em} onChange={(e) => setF({ ...f, site_autorizado_em: e.target.value })} max={new Date().toISOString().slice(0, 10)} /></label>
          <label>WhatsApp no site<input value={f.site_whatsapp} onChange={(e) => setF({ ...f, site_whatsapp: e.target.value })} inputMode="tel" placeholder={`Vazio = ${formataTelefone(p.telefone) || 'telefone do cadastro'}`} /></label>
        </div>
        <label>Frase curta ({140 - f.site_frase.length})
          <input value={f.site_frase} maxLength={140} onChange={(e) => setF({ ...f, site_frase: e.target.value })} placeholder="Ex.: Construção e reforma há 20 anos, especialista em sobrado" />
        </label>
        <div>
          <div className="muted" style={{ marginBottom: 6 }}>Cidades onde atende</div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {CIDADES_SITE.map((c) => (
              <button type="button" key={c} className={`btn sm ${f.site_cidades.includes(c) ? 'primary' : ''}`} onClick={() => alternaCidade(c)}>{c}</button>
            ))}
          </div>
        </div>
        <label>Selo "Recomendado pela fábrica"
          <select value={f.site_selo} onChange={(e) => setF({ ...f, site_selo: e.target.value })}>
            <option value="auto">Automático: {OBRAS_SELO}+ obras em 12 meses (hoje: {obras12m}, {obras12m >= OBRAS_SELO ? 'com selo' : 'sem selo'})</option>
            <option value="sempre">Sempre: dar o selo</option>
            <option value="nunca">Nunca: não dar o selo</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={f.site_publicado} onChange={(e) => setF({ ...f, site_publicado: e.target.checked })} /> Publicar no site agora</label>
        <div className="muted small">O site mostra só o nome (ou apelido), profissão, cidades, frase, foto e WhatsApp. Nada de gratificação, Pix ou observações.</div>
        <div className="foot">
          {p.site_publicado && <a className="btn ghost" href={URL_PAGINA} target="_blank" rel="noreferrer">Ver a página</a>}
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={ocupado || enviandoFoto}>Salvar</button>
        </div>
      </form>
    </Modal>
  )
}
