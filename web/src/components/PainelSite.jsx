import { useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, q } from '../supabase'
import { useCarregar, Carregando, Erro } from './ui'
import { Avatar, mensagemAutorizacao } from './VitrineSite'
import { dataBR, linkWhats, formataTelefone } from '../util'

const URL_PAGINA = 'https://carvalholajes.com.br/profissionais/'
const hoje = () => new Date().toLocaleDateString('sv-SE') // AAAA-MM-DD no fuso local

// Aba "Site" da lista de profissionais: pedir autorização, publicar em lote, tirar do site
export default function PainelSite() {
  const [busca, setBusca] = useState('')
  const [marcados, setMarcados] = useState(null) // ids marcados para publicar (null = todos)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const { data, erro: erroCarga, carregando, recarregar } = useCarregar(() =>
    q(supabase.from('crm_profissionais')
      .select('id, nome, apelido, telefone, cidade, site_publicado, site_autorizado_em, site_cidades, site_frase, site_foto_url, categoria:crm_categorias(nome)')
      .eq('ativo', true).order('nome')))

  if (!data) return <Carregando carregando={carregando} erro={erroCarga} />

  const nomeSite = (p) => p.apelido || p.nome
  const cidadesDe = (p) => (p.site_cidades?.length ? p.site_cidades : p.cidade ? [p.cidade] : [])
  const publicados = data.filter((p) => p.site_publicado)
  const prontos = data.filter((p) => !p.site_publicado && p.site_autorizado_em)
  const t = busca.trim().toLowerCase()
  const aguardando = data.filter((p) => !p.site_autorizado_em &&
    (!t || [p.nome, p.apelido, p.cidade].some((v) => (v || '').toLowerCase().includes(t))))
  const sel = marcados ?? prontos.map((p) => p.id)

  const rodar = async (fn) => {
    setOcupado(true); setErro('')
    try { await fn(); setMarcados(null); recarregar() } catch (e) { setErro(e.message) } finally { setOcupado(false) }
  }
  const publicar = () => {
    const ids = sel.filter((id) => prontos.some((p) => p.id === id))
    if (!ids.length) return
    if (!window.confirm(`Publicar ${ids.length} profissional(is) no site agora?`)) return
    rodar(() => q(supabase.from('crm_profissionais').update({ site_publicado: true }).in('id', ids)))
  }
  const autorizou = (p) => rodar(() => q(supabase.from('crm_profissionais').update({ site_autorizado_em: hoje() }).eq('id', p.id)))
  const tirar = (p) => {
    if (!window.confirm(`Tirar ${nomeSite(p)} do site? A autorização fica guardada.`)) return
    rodar(() => q(supabase.from('crm_profissionais').update({ site_publicado: false }).eq('id', p.id)))
  }
  const alterna = (id) => setMarcados(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id])

  const Pessoa = ({ p }) => (
    <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
      <Avatar nome={nomeSite(p)} foto={p.site_foto_url} tam={36} />
      <div>
        <Link to={`/profissionais/${p.id}`}><b>{nomeSite(p)}</b></Link>
        <div className="muted small">{p.categoria?.nome || 'Sem categoria'} · {cidadesDe(p).join(', ') || 'sem cidade'}</div>
      </div>
    </div>
  )
  const Faltando = ({ p }) => (
    <div className="row" style={{ gap: 4 }}>
      {!cidadesDe(p).length && <span className="badge bad">sem cidade</span>}
      {!p.site_foto_url && <span className="badge">sem foto</span>}
      {!p.site_frase && <span className="badge">sem frase</span>}
    </div>
  )

  return (
    <div className="stack">
      <Erro msg={erro} />
      <div className="kpis">
        <div className="kpi"><b>{publicados.length}</b><span>No site</span></div>
        <div className="kpi"><b>{prontos.length}</b><span>Autorizaram, falta publicar</span></div>
        <div className="kpi"><b>{data.length - publicados.length - prontos.length}</b><span>Sem autorização</span></div>
      </div>

      <div className="card">
        <div className="row between" style={{ marginBottom: 10 }}>
          <div><b>Prontos para publicar</b><div className="muted small">Já autorizaram. Foto e frase são opcionais: dá para completar depois, pela ficha.</div></div>
          <button className="btn primary" disabled={ocupado || !sel.length} onClick={publicar}>Publicar no site ({sel.length})</button>
        </div>
        {prontos.length === 0 ? <p className="muted" style={{ margin: 0 }}>Ninguém esperando. Quando um profissional autorizar, clique em “Autorizou” na lista de baixo.</p> : (
          <table><tbody>
            {prontos.map((p) => (
              <tr key={p.id}>
                <td style={{ width: 28 }}><input type="checkbox" checked={sel.includes(p.id)} onChange={() => alterna(p.id)} aria-label={`Publicar ${nomeSite(p)}`} /></td>
                <td><Pessoa p={p} /></td>
                <td className="hide-m"><Faltando p={p} /></td>
                <td className="muted small hide-m">autorizou em {dataBR(p.site_autorizado_em)}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>

      <div className="card">
        <div className="row between" style={{ marginBottom: 10 }}>
          <div><b>Aguardando autorização</b><div className="muted small">Peça pelo WhatsApp. Quando ele responder que pode, clique em “Autorizou” (fica registrada a data de hoje).</div></div>
          <input style={{ flex: '0 1 240px' }} placeholder="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        {aguardando.length === 0 ? <p className="muted" style={{ margin: 0 }}>Ninguém aqui.</p> : (
          <table><tbody>
            {aguardando.map((p) => {
              const link = linkWhats(p.telefone, mensagemAutorizacao(nomeSite(p)))
              return (
                <tr key={p.id}>
                  <td><Pessoa p={p} /></td>
                  <td className="muted small hide-m num">{formataTelefone(p.telefone) || 'sem telefone'}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {link && <a className="btn sm" href={link} target="_blank" rel="noreferrer">Pedir no WhatsApp</a>}{' '}
                    <button className="btn sm" disabled={ocupado} onClick={() => autorizou(p)}>Autorizou ✓</button>
                  </td>
                </tr>
              )
            })}
          </tbody></table>
        )}
      </div>

      <div className="card">
        <div className="row between" style={{ marginBottom: 10 }}>
          <b>No site agora</b>
          <a className="btn ghost sm" href={URL_PAGINA} target="_blank" rel="noreferrer">Ver a página</a>
        </div>
        {publicados.length === 0 ? <p className="muted" style={{ margin: 0 }}>Ninguém publicado ainda.</p> : (
          <table><tbody>
            {publicados.map((p) => (
              <tr key={p.id}>
                <td><Pessoa p={p} /></td>
                <td className="hide-m"><Faltando p={p} /></td>
                <td style={{ textAlign: 'right' }}><button className="btn ghost sm" disabled={ocupado} onClick={() => tirar(p)}>Tirar do site</button></td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
    </div>
  )
}
