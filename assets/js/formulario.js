/* =====================================================================
   IFL Jovem BH · Processo Seletivo
   Formulário de inscrição:
   - monta as perguntas a partir de config/formulario.json;
   - divide em etapas, confere as respostas e guarda um rascunho no aparelho;
   - recebe o comprovante do PIX e envia tudo para a planilha (Apps Script).

   Modo de teste da diretoria: abra qualquer página do site com ?teste=CHAVE (o link
   aparece no menu "Processo Seletivo > Verificar configuração" da planilha; veja
   edicao.js). O formulário abre mesmo fora do prazo e a inscrição é gravada como TESTE.

   Sem o endereço da planilha (api.url vazio em config/edicao.json), o envio é
   só simulado. Serve para ver o site antes de conectar a planilha.
   ===================================================================== */
(function () {
  'use strict';

  var V = window.IFLValidacao;
  var IFL = window.IFL;

  var LIMITE_ARQUIVO = 10 * 1024 * 1024;
  var COMPRIMIR_ACIMA_DE = 3 * 1024 * 1024;
  var DIMENSAO_MAXIMA = 2400;
  var VALOR_OUTRO = '__outro__';
  var VALIDADE_RASCUNHO = 45 * 24 * 3600 * 1000;
  var TEMPO_LIMITE_ENVIO = 180000;
  var AVISO_ULTIMAS_HORAS = 6 * 3600 * 1000;
  var NS_SVG = 'http://www.w3.org/2000/svg';
  var TIPOS_DIGITADOS = ['texto', 'texto-longo', 'email', 'telefone', 'cpf', 'data'];
  var MIME_POR_EXTENSAO = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf' };

  var ICONES = {
    upload: ['M12 16V4', 'M7 9l5-5 5 5', 'M4 15v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3'],
    arquivo: ['M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z', 'M14 3v5h5', 'M9 13h6M9 17h4'],
    copiar: ['M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z', 'M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3'],
    externo: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4']
  };

  var MASCARAS = {
    cpf: V.formatarCPF,
    telefone: V.formatarTelefone,
    data: V.formatarData
  };

  var ATRIBUTOS_POR_TIPO = {
    texto: { type: 'text' },
    email: { type: 'email', inputmode: 'email', spellcheck: 'false', autocapitalize: 'none' },
    telefone: { type: 'tel', inputmode: 'tel', placeholder: '(31) 99999-9999' },
    cpf: { type: 'text', inputmode: 'numeric', placeholder: '000.000.000-00' },
    data: { type: 'text', inputmode: 'numeric', placeholder: 'dd/mm/aaaa' }
  };

  var area = document.getElementById('area-inscricao');
  var prefereMenosMovimento = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var estado = {
    edicao: null,
    formulario: null,
    perguntas: [],
    porId: {},
    porPapel: {},
    etapaDe: {},
    etapaAtual: 0,
    respostas: {},
    arquivo: null,
    idEnvio: '',
    iniciadoEm: 0,
    chaveTeste: '',
    tela: '',
    enviando: false,
    el: {}
  };

  /* =================================================================
     Utilidades
     ================================================================= */

  function h(tag, atributos, filhos) {
    var elemento = document.createElement(tag);
    Object.keys(atributos || {}).forEach(function (nome) {
      var valor = atributos[nome];
      if (valor == null || valor === false) return;
      if (nome === 'class') elemento.className = valor;
      else if (nome === 'text') elemento.textContent = valor;
      else if (valor === true) elemento.setAttribute(nome, '');
      else elemento.setAttribute(nome, String(valor));
    });
    (filhos || []).forEach(function (filho) {
      if (filho == null) return;
      elemento.appendChild(typeof filho === 'string' ? document.createTextNode(filho) : filho);
    });
    return elemento;
  }

  function icone(nome, classe) {
    var svg = document.createElementNS(NS_SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (classe) svg.setAttribute('class', classe);
    ICONES[nome].forEach(function (d) {
      var caminho = document.createElementNS(NS_SVG, 'path');
      caminho.setAttribute('d', d);
      svg.appendChild(caminho);
    });
    return svg;
  }

  function interpolar(texto) {
    var valores = {
      edicao: estado.edicao.edicao,
      valorTaxa: IFL.moeda(estado.edicao.taxa.valor),
      valorTaxaPorExtenso: estado.edicao.taxa.valorPorExtenso
    };
    return String(texto).replace(/\{(\w+)\}/g, function (todo, nome) {
      return valores[nome] != null ? String(valores[nome]) : todo;
    });
  }

  function lerLocal(chave) {
    try { return window.localStorage.getItem(chave); } catch (erro) { return null; }
  }

  function gravarLocal(chave, valor) {
    try { window.localStorage.setItem(chave, valor); return true; } catch (erro) { return false; }
  }

  function apagarLocal(chave) {
    try { window.localStorage.removeItem(chave); } catch (erro) { /* sem armazenamento */ }
  }

  function gerarId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    var bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.prototype.map.call(bytes, function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
  }

  function formatarTamanho(bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    return (bytes / 1048576).toFixed(1).replace('.', ',') + ' MB';
  }

  function primeiroNome(nome) {
    return String(nome || '').trim().split(/\s+/)[0] || '';
  }

  function rolarPara(elemento, bloco) {
    elemento.scrollIntoView({ block: bloco || 'start', behavior: prefereMenosMovimento ? 'auto' : 'smooth' });
  }

  function anunciar(texto) {
    var regiao = estado.el.anuncio;
    if (!regiao) return;
    regiao.textContent = '';
    setTimeout(function () { regiao.textContent = texto; }, 50);
  }

  /* =================================================================
     Início
     ================================================================= */

  function prepararConfiguracao(formulario) {
    estado.formulario = formulario;
    formulario.etapas.forEach(function (etapa, indice) {
      etapa.perguntas.forEach(function (pergunta) {
        estado.perguntas.push(pergunta);
        estado.porId[pergunta.id] = pergunta;
        estado.etapaDe[pergunta.id] = indice;
        if (pergunta.papel) estado.porPapel[pergunta.papel] = pergunta;
      });
    });
  }

  function iniciar() {
    estado.chaveTeste = IFL.chaveTeste();
    Promise.all([IFL.pronto, IFL.carregarJSON('config/formulario.json')])
      .then(function (resultados) {
        estado.edicao = resultados[0];
        prepararConfiguracao(resultados[1]);
        decidirTela();
        IFL.aoMudarSituacao(function () {
          if (estado.tela === 'antes' || estado.tela === 'encerrado') decidirTela();
        });
      })
      .catch(function (erro) {
        if (window.console) window.console.error(erro);
        mostrarModelo('modelo-tela-erro-carregar');
        var botao = area.querySelector('[data-recarregar]');
        if (botao) botao.addEventListener('click', function () { window.location.reload(); });
      });

    window.addEventListener('beforeunload', function (evento) {
      if (!estado.enviando) return;
      evento.preventDefault();
      evento.returnValue = '';
    });
  }

  function decidirTela() {
    var situacao = estado.chaveTeste ? 'aberto' : IFL.situacao(estado.edicao);
    if (situacao === 'antes') return mostrarAntes();
    if (situacao === 'encerrado') return mostrarEncerrado();
    if (estado.tela !== 'formulario') mostrarFormulario();
  }

  /* =================================================================
     Telas simples (antes, encerrado, erros)
     ================================================================= */

  function mostrarModelo(id, focar) {
    IFL.pararContagens();
    var conteudo = IFL.clonarModelo(id);
    if (estado.edicao) IFL.preencher(conteudo, estado.edicao);
    area.textContent = '';
    area.appendChild(conteudo);
    if (focar) focarTitulo(area);
    return area;
  }

  function focarTitulo(raiz) {
    var titulo = raiz.querySelector('h1, h2');
    if (titulo) titulo.focus({ preventScroll: true });
    rolarPara(area);
  }

  function mostrarAntes() {
    estado.tela = 'antes';
    mostrarModelo('modelo-tela-antes');
    var contagem = area.querySelector('[data-contagem]');
    if (contagem) IFL.iniciarContagem(contagem, Date.parse(estado.edicao.inscricoes.abertura), decidirTela);
  }

  function mostrarEncerrado() {
    estado.tela = 'encerrado';
    mostrarModelo('modelo-tela-encerrado');
  }

  /* =================================================================
     Formulário
     ================================================================= */

  function mostrarFormulario() {
    estado.tela = 'formulario';
    mostrarModelo('modelo-formulario');
    var raiz = h('div', { 'data-raiz-formulario': true });
    while (area.firstChild) raiz.appendChild(area.firstChild);
    area.appendChild(raiz);

    estado.el = {
      raiz: raiz,
      form: raiz.querySelector('[data-formulario]'),
      etapas: raiz.querySelector('[data-etapas]'),
      etapaMovel: raiz.querySelector('[data-etapa-movel]'),
      conteudo: raiz.querySelector('[data-etapas-conteudo]'),
      avisos: raiz.querySelector('[data-avisos]'),
      voltar: raiz.querySelector('[data-voltar]'),
      continuar: raiz.querySelector('[data-continuar]'),
      rascunho: raiz.querySelector('[data-rascunho]'),
      armadilha: raiz.querySelector('[data-armadilha]'),
      anuncio: h('p', { class: 'oculto-visualmente', 'aria-live': 'polite' }),
      tela: null
    };
    raiz.appendChild(estado.el.anuncio);

    renderizarIndicador();
    estado.formulario.etapas.forEach(function (etapa, indice) {
      estado.el.conteudo.appendChild(criarEtapa(etapa, indice));
    });
    ligarEventos();

    var rascunho = restaurarRascunho();
    if (!estado.idEnvio) estado.idEnvio = gerarId();
    if (!estado.iniciadoEm) estado.iniciadoEm = Date.now();
    atualizarCondicionais();
    mostrarAvisosIniciais(rascunho);
    irParaEtapa(rascunho ? rascunho.etapa : 0, { focar: false });
  }

  function renderizarIndicador() {
    estado.formulario.etapas.forEach(function (etapa, indice) {
      estado.el.etapas.appendChild(h('li', { 'data-indicador': indice }, [
        h('span', { class: 'etapas__rotulo' }, [
          h('span', { class: 'etapas__numero', text: (indice + 1) + '.' }),
          etapa.tituloCurto || etapa.titulo
        ]),
        h('span', { class: 'oculto-visualmente', 'data-indicador-estado': true })
      ]));
    });
  }

  function atualizarIndicador() {
    estado.el.etapas.querySelectorAll('[data-indicador]').forEach(function (item) {
      var indice = Number(item.getAttribute('data-indicador'));
      var feita = indice < estado.etapaAtual;
      item.classList.toggle('feita', feita);
      if (indice === estado.etapaAtual) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
      item.querySelector('[data-indicador-estado]').textContent = feita ? ' (concluída)' : (indice === estado.etapaAtual ? ' (etapa atual)' : '');
    });
    var etapa = estado.formulario.etapas[estado.etapaAtual];
    estado.el.etapaMovel.textContent = 'Etapa ' + (estado.etapaAtual + 1) + ' de ' + estado.formulario.etapas.length + ' · ' + etapa.titulo;
  }

  function criarEtapa(etapa, indice) {
    var secao = h('section', {
      class: 'etapa-formulario',
      'data-etapa': indice,
      'aria-labelledby': 'titulo-etapa-' + indice,
      hidden: true
    });
    secao.appendChild(h('h2', { id: 'titulo-etapa-' + indice, tabindex: '-1', text: etapa.titulo }));
    if (etapa.descricao && etapa.descricao.length) {
      var descricao = h('div', { class: 'etapa-formulario__descricao' });
      etapa.descricao.forEach(function (paragrafo) { descricao.appendChild(h('p', { text: interpolar(paragrafo) })); });
      secao.appendChild(descricao);
    }
    etapa.perguntas.forEach(function (pergunta) { secao.appendChild(criarCampo(pergunta)); });
    return secao;
  }

  /* ---------------- Campos ---------------- */

  function rotulo(pergunta, texto) {
    var fragmento = document.createDocumentFragment();
    fragmento.appendChild(document.createTextNode(interpolar(texto || pergunta.rotulo)));
    if (pergunta.obrigatoria) {
      fragmento.appendChild(h('span', { class: 'obrigatorio', 'aria-hidden': 'true', text: ' *' }));
      fragmento.appendChild(h('span', { class: 'oculto-visualmente', text: ' (obrigatória)' }));
    } else {
      fragmento.appendChild(h('span', { class: 'campo__opcional', text: '(opcional)' }));
    }
    return fragmento;
  }

  function elementosDeApoio(pergunta, idBase) {
    return {
      ajuda: pergunta.ajuda ? h('p', { class: 'campo__ajuda', id: idBase + '-ajuda', text: interpolar(pergunta.ajuda) }) : null,
      erro: h('p', { class: 'campo__erro', id: idBase + '-erro', hidden: true })
    };
  }

  function descricaoDe(pergunta, idBase, extras) {
    var ids = [];
    if (pergunta.ajuda) ids.push(idBase + '-ajuda');
    (extras || []).forEach(function (id) { ids.push(id); });
    ids.push(idBase + '-erro');
    return ids.join(' ');
  }

  function criarCampo(pergunta) {
    switch (pergunta.tipo) {
      case 'pix': return criarBlocoPix(pergunta);
      case 'escolha': return criarEscolha(pergunta);
      case 'aceite': return criarAceite(pergunta);
      case 'arquivo': return criarArquivo(pergunta);
      default: return criarCampoDigitado(pergunta);
    }
  }

  function criarCampoDigitado(pergunta) {
    var idBase = 'campo-' + pergunta.id;
    var apoio = elementosDeApoio(pergunta, idBase);
    var longo = pergunta.tipo === 'texto-longo';
    var limite = V.limiteDe(pergunta);
    var atributos = {
      id: idBase,
      class: 'entrada',
      name: pergunta.id,
      'data-pergunta': pergunta.id,
      'aria-required': pergunta.obrigatoria ? 'true' : null,
      'aria-describedby': descricaoDe(pergunta, idBase, longo ? [idBase + '-contador'] : [])
    };
    var base = ATRIBUTOS_POR_TIPO[pergunta.tipo] || ATRIBUTOS_POR_TIPO.texto;
    if (!longo) Object.keys(base).forEach(function (nome) { atributos[nome] = base[nome]; });
    if (pergunta.autocompletar) atributos.autocomplete = pergunta.autocompletar;
    else if (MASCARAS[pergunta.tipo]) atributos.autocomplete = 'off';
    if (!MASCARAS[pergunta.tipo]) atributos.maxlength = limite;
    if (longo) atributos.rows = 6;

    var campo = h(longo ? 'textarea' : 'input', atributos);
    var wrapper = h('div', { class: 'campo', 'data-campo': pergunta.id, hidden: pergunta.mostrarSe ? true : null });
    var label = h('label', { for: idBase });
    label.appendChild(rotulo(pergunta));
    wrapper.appendChild(label);
    if (apoio.ajuda) wrapper.appendChild(apoio.ajuda);
    wrapper.appendChild(campo);
    if (longo) {
      wrapper.appendChild(h('span', { class: 'contador', id: idBase + '-contador', 'data-contador': pergunta.id, text: '0 de ' + limite + ' caracteres' }));
    }
    if (pergunta.tipo === 'email') {
      var botaoSugestao = h('button', { type: 'button', class: 'botao botao--link', 'data-aplicar-sugestao': pergunta.id });
      wrapper.appendChild(h('p', { class: 'sugestao', 'data-sugestao': pergunta.id, hidden: true }, ['Você quis dizer ', botaoSugestao, '?']));
    }
    wrapper.appendChild(apoio.erro);
    return wrapper;
  }

  function criarEscolha(pergunta) {
    var idBase = 'campo-' + pergunta.id;
    var apoio = elementosDeApoio(pergunta, idBase);
    var grupo = h('fieldset', {
      class: 'campo',
      'data-campo': pergunta.id,
      id: idBase,
      'aria-describedby': descricaoDe(pergunta, idBase),
      hidden: pergunta.mostrarSe ? true : null
    });
    var legenda = h('legend');
    legenda.appendChild(rotulo(pergunta));
    grupo.appendChild(legenda);
    if (apoio.ajuda) grupo.appendChild(apoio.ajuda);

    /* Uma resposta: botões de opção. Várias ("multipla"): caixas de seleção, como no Google Forms. */
    var tipoEntrada = pergunta.multipla ? 'checkbox' : 'radio';
    var opcoes = h('div', { class: 'opcoes' });
    (pergunta.opcoes || []).forEach(function (texto, indice) {
      var idOpcao = idBase + '-' + indice;
      opcoes.appendChild(h('label', { class: 'opcao', for: idOpcao }, [
        h('input', { type: tipoEntrada, id: idOpcao, name: pergunta.id, value: texto, 'data-pergunta': pergunta.id }),
        h('span', { class: 'opcao__texto', text: texto })
      ]));
    });
    if (pergunta.permiteOutro) {
      var idOutro = idBase + '-outro';
      opcoes.appendChild(h('label', { class: 'opcao', for: idOutro }, [
        h('input', { type: tipoEntrada, id: idOutro, name: pergunta.id, value: VALOR_OUTRO, 'data-pergunta': pergunta.id }),
        h('span', { class: 'opcao__texto', text: 'Outro' })
      ]));
      opcoes.appendChild(h('div', { class: 'opcao__outro', 'data-caixa-outro': pergunta.id, hidden: true }, [
        h('label', { class: 'oculto-visualmente', for: idBase + '-outro-texto', text: 'Escreva sua resposta para “Outro”' }),
        h('input', {
          type: 'text',
          id: idBase + '-outro-texto',
          class: 'entrada',
          'data-outro-de': pergunta.id,
          maxlength: V.LIMITE_OUTRO,
          placeholder: 'Escreva aqui'
        })
      ]));
    }
    grupo.appendChild(opcoes);
    grupo.appendChild(apoio.erro);
    return grupo;
  }

  function linkDoAceite(link) {
    var destino = link.destino === 'edital' ? estado.edicao.links.edital
      : link.destino === 'privacidade' ? 'privacidade.html' : link.destino;
    return h('a', { class: 'campo__link', href: destino, target: '_blank', rel: 'noopener' }, [
      link.texto,
      h('span', { class: 'oculto-visualmente', text: ' (abre em nova aba)' }),
      icone('externo', 'campo__link-icone')
    ]);
  }

  function criarAceite(pergunta) {
    var idBase = 'campo-' + pergunta.id;
    var apoio = elementosDeApoio(pergunta, idBase);
    var extras = pergunta.descricao ? [idBase + '-descricao'] : [];
    var grupo = h('div', { class: 'campo campo--aceite', 'data-campo': pergunta.id });
    if (pergunta.titulo) grupo.appendChild(h('p', { class: 'campo__titulo', text: interpolar(pergunta.titulo) }));
    if (pergunta.descricao) grupo.appendChild(h('p', { class: 'campo__descricao', id: idBase + '-descricao', text: interpolar(pergunta.descricao) }));
    var texto = h('span');
    texto.appendChild(rotulo(pergunta));
    grupo.appendChild(h('label', { class: 'aceite', for: idBase }, [
      h('input', {
        type: 'checkbox',
        id: idBase,
        name: pergunta.id,
        'data-pergunta': pergunta.id,
        'aria-required': pergunta.obrigatoria ? 'true' : null,
        'aria-describedby': descricaoDe(pergunta, idBase, extras)
      }),
      texto
    ]));
    if (apoio.ajuda) grupo.appendChild(apoio.ajuda);
    if (pergunta.link) grupo.appendChild(linkDoAceite(pergunta.link));
    grupo.appendChild(apoio.erro);
    return grupo;
  }

  function criarArquivo(pergunta) {
    var idBase = 'campo-' + pergunta.id;
    var apoio = elementosDeApoio(pergunta, idBase);
    var grupo = h('div', { class: 'campo', 'data-campo': pergunta.id });
    var titulo = h('p', { class: 'campo__titulo', id: idBase + '-rotulo' });
    titulo.appendChild(rotulo(pergunta));
    grupo.appendChild(titulo);
    if (apoio.ajuda) grupo.appendChild(apoio.ajuda);
    grupo.appendChild(h('div', { class: 'arquivo', 'data-arquivo-area': true }, [
      h('input', {
        type: 'file',
        id: idBase,
        name: pergunta.id,
        accept: 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.heic,.heif',
        'data-arquivo': pergunta.id,
        'aria-labelledby': idBase + '-rotulo',
        'aria-describedby': descricaoDe(pergunta, idBase),
        'aria-required': pergunta.obrigatoria ? 'true' : null
      }),
      h('div', { class: 'arquivo__area', 'aria-hidden': 'true' }, [
        icone('upload'),
        h('strong', { text: 'Toque para anexar o comprovante' }),
        h('span', { text: 'ou arraste o arquivo para cá' })
      ])
    ]));
    grupo.appendChild(h('div', { class: 'anexo', 'data-anexo': true, hidden: true }, [
      h('div', { class: 'anexo__miniatura', 'data-miniatura': true }),
      h('div', { class: 'anexo__dados' }, [
        h('span', { class: 'anexo__nome', 'data-anexo-nome': true }),
        h('span', { class: 'anexo__info', 'data-anexo-info': true })
      ]),
      h('button', { type: 'button', class: 'botao botao--link', 'data-trocar-arquivo': pergunta.id, text: 'Trocar arquivo' })
    ]));
    grupo.appendChild(h('p', { class: 'campo__status', 'data-arquivo-status': true, 'aria-live': 'polite' }));
    grupo.appendChild(apoio.erro);
    return grupo;
  }

  function criarBlocoPix(pergunta) {
    var taxa = estado.edicao.taxa;
    var textos = pergunta.texto || [];
    var bloco = h('section', { class: 'pix', 'aria-labelledby': 'pix-titulo' });
    bloco.appendChild(h('h3', { id: 'pix-titulo', text: pergunta.titulo || 'Taxa de inscrição' }));
    if (textos[0]) bloco.appendChild(h('p', { text: interpolar(textos[0]) }));
    bloco.appendChild(h('p', { class: 'pix__rotulo', text: 'Valor' }));
    bloco.appendChild(h('p', { class: 'pix__valor', text: IFL.moeda(taxa.valor) }));
    bloco.appendChild(h('p', { class: 'pix__rotulo', id: 'pix-chave-rotulo', text: 'Chave PIX (e-mail)' }));
    var botao = h('button', { type: 'button', class: 'botao botao--azul', 'data-copiar-pix': true }, [
      icone('copiar', 'botao__icone'),
      h('span', { 'data-copiar-texto': true, text: 'Copiar chave' })
    ]);
    bloco.appendChild(h('div', { class: 'pix__chave' }, [
      h('code', { 'data-chave-pix': true, 'aria-labelledby': 'pix-chave-rotulo', text: taxa.chavePix }),
      botao
    ]));
    if (taxa.recebedor) {
      bloco.appendChild(h('p', { class: 'pix__recebedor' }, ['Recebedor: ', h('strong', { text: taxa.recebedor })]));
    }
    textos.slice(1).forEach(function (paragrafo) { bloco.appendChild(h('p', { text: interpolar(paragrafo) })); });
    if (pergunta.observacao) bloco.appendChild(h('p', { class: 'pix__nota', text: interpolar(pergunta.observacao) }));
    return bloco;
  }

  /* ---------------- Leitura e escrita dos valores ---------------- */

  function campoDe(id) {
    return estado.el.form.querySelector('[data-campo="' + id + '"]');
  }

  function controlesDe(id) {
    return Array.prototype.slice.call(estado.el.form.querySelectorAll('[data-pergunta="' + id + '"], [data-arquivo="' + id + '"]'));
  }

  function lerValor(pergunta) {
    var form = estado.el.form;
    if (pergunta.tipo === 'arquivo') return estado.arquivo ? estado.arquivo.nome : '';
    if (pergunta.tipo === 'aceite') {
      var caixa = form.querySelector('[data-pergunta="' + pergunta.id + '"]');
      return Boolean(caixa && caixa.checked);
    }
    if (pergunta.tipo === 'escolha') {
      var marcadas = Array.prototype.map.call(form.querySelectorAll('input[name="' + pergunta.id + '"]:checked'), function (opcao) {
        if (opcao.value !== VALOR_OUTRO) return opcao.value;
        var outro = form.querySelector('[data-outro-de="' + pergunta.id + '"]');
        return V.PREFIXO_OUTRO + (outro ? outro.value.trim() : '');
      });
      if (pergunta.multipla) return marcadas;
      return marcadas.length ? marcadas[0] : '';
    }
    var campo = form.querySelector('[data-pergunta="' + pergunta.id + '"]');
    return campo ? campo.value : '';
  }

  function escreverValor(pergunta, valor) {
    var form = estado.el.form;
    if (pergunta.tipo === 'aceite') {
      var caixa = form.querySelector('[data-pergunta="' + pergunta.id + '"]');
      if (caixa) caixa.checked = valor === true;
      return;
    }
    if (pergunta.tipo === 'escolha') {
      /* Uma lista para as de várias respostas; um texto só também vale (rascunho antigo). */
      var lista = V.listaDeEscolhas(valor);
      if (!pergunta.multipla) lista = lista.slice(0, 1);
      var prefixo = V.PREFIXO_OUTRO.trim();
      var textoOutro = null;
      lista.forEach(function (item) {
        if (pergunta.permiteOutro && (pergunta.opcoes || []).indexOf(item) === -1 && item.indexOf(prefixo) === 0) {
          textoOutro = item.slice(prefixo.length).trim();
        }
      });
      Array.prototype.forEach.call(form.querySelectorAll('input[name="' + pergunta.id + '"]'), function (opcao) {
        opcao.checked = opcao.value === VALOR_OUTRO ? textoOutro !== null : lista.indexOf(opcao.value) !== -1;
      });
      var campoOutro = form.querySelector('[data-outro-de="' + pergunta.id + '"]');
      if (campoOutro && textoOutro !== null) campoOutro.value = textoOutro;
      atualizarOutro(pergunta);
      return;
    }
    if (pergunta.tipo === 'arquivo') return;
    var campo = form.querySelector('[data-pergunta="' + pergunta.id + '"]');
    if (!campo) return;
    campo.value = MASCARAS[pergunta.tipo] ? MASCARAS[pergunta.tipo](valor) : String(valor || '');
    if (pergunta.tipo === 'texto-longo') atualizarContador(campo, pergunta);
  }

  function aplicarMascara(campo, formatar) {
    var valor = campo.value;
    var posicao = campo.selectionStart == null ? valor.length : campo.selectionStart;
    var digitosAntes = V.somenteDigitos(valor.slice(0, posicao)).length;
    var formatado = formatar(valor);
    if (formatado === valor) return;
    campo.value = formatado;
    if (document.activeElement !== campo) return;
    var novaPosicao = 0;
    var contados = 0;
    while (novaPosicao < formatado.length && contados < digitosAntes) {
      if (/\d/.test(formatado.charAt(novaPosicao))) contados++;
      novaPosicao++;
    }
    try { campo.setSelectionRange(novaPosicao, novaPosicao); } catch (erro) { /* alguns tipos não aceitam */ }
  }

  function atualizarContador(campo, pergunta) {
    var contador = estado.el.form.querySelector('[data-contador="' + pergunta.id + '"]');
    if (contador) contador.textContent = campo.value.length + ' de ' + V.limiteDe(pergunta) + ' caracteres';
  }

  function atualizarOutro(pergunta) {
    var caixa = estado.el.form.querySelector('[data-caixa-outro="' + pergunta.id + '"]');
    if (!caixa) return;
    var opcaoOutro = estado.el.form.querySelector('input[name="' + pergunta.id + '"][value="' + VALOR_OUTRO + '"]');
    caixa.hidden = !(opcaoOutro && opcaoOutro.checked);
  }

  /* ---------------- Regras condicionais ---------------- */

  function contextoAtual() {
    return V.montarContexto(estado.perguntas, estado.respostas, IFL.hojeEmBrasilia(), estado.edicao.publico);
  }

  function atualizarCondicionais() {
    var contexto = contextoAtual();
    estado.perguntas.forEach(function (pergunta) {
      if (!pergunta.mostrarSe) return;
      var campo = campoDe(pergunta.id);
      if (campo) campo.hidden = !V.perguntaVisivel(pergunta, contexto);
    });
  }

  /* ---------------- Erros ---------------- */

  function mostrarErro(id, mensagem) {
    var campo = campoDe(id);
    var erro = document.getElementById('campo-' + id + '-erro');
    if (!campo || !erro) return;
    campo.classList.add('campo--erro');
    erro.textContent = mensagem;
    erro.hidden = false;
    controlesDe(id).forEach(function (controle) { controle.setAttribute('aria-invalid', 'true'); });
  }

  function limparErro(id) {
    var campo = campoDe(id);
    var erro = document.getElementById('campo-' + id + '-erro');
    if (!campo || !erro) return;
    campo.classList.remove('campo--erro');
    erro.textContent = '';
    erro.hidden = true;
    controlesDe(id).forEach(function (controle) { controle.removeAttribute('aria-invalid'); });
  }

  function temErro(id) {
    var campo = campoDe(id);
    return Boolean(campo && campo.classList.contains('campo--erro'));
  }

  function validarArquivoAtual(pergunta) {
    var anexo = estado.arquivo;
    if (!anexo && !pergunta.obrigatoria) return '';
    return V.validarArquivo(anexo ? { nome: anexo.nome, tipo: anexo.tipo, tamanho: anexo.tamanho } : null, LIMITE_ARQUIVO);
  }

  /* Confere uma pergunta. Com mostrar = true, exibe ou apaga a mensagem na tela. */
  function validarCampo(pergunta, mostrar) {
    var contexto = contextoAtual();
    if (!V.perguntaRespondivel(pergunta) || !V.perguntaVisivel(pergunta, contexto)) {
      limparErro(pergunta.id);
      return '';
    }
    var mensagem = pergunta.tipo === 'arquivo'
      ? validarArquivoAtual(pergunta)
      : V.validarResposta(pergunta, estado.respostas[pergunta.id], contexto);
    /* Sem a função, o navegador ainda tem o validacao.js antigo guardado: segue sem cobrar o sobrenome. */
    if (!mensagem && pergunta.papel === 'indicacao' && V.erroNaIndicacao) {
      mensagem = V.erroNaIndicacao(estado.respostas[pergunta.id]);
    }
    if (mostrar) {
      if (mensagem) mostrarErro(pergunta.id, mensagem);
      else limparErro(pergunta.id);
    }
    return mensagem;
  }

  function validarEtapa(indice) {
    var erros = [];
    estado.formulario.etapas[indice].perguntas.forEach(function (pergunta) {
      if (!V.perguntaRespondivel(pergunta)) return;
      if (pergunta.tipo !== 'arquivo') estado.respostas[pergunta.id] = lerValor(pergunta);
      if (validarCampo(pergunta, true)) erros.push(pergunta.id);
    });
    return erros;
  }

  function focarCampo(id) {
    var campo = campoDe(id);
    if (!campo) return;
    var controle = campo.querySelector('input:checked, input:not([type="hidden"]), textarea');
    rolarPara(campo, 'center');
    if (controle) controle.focus({ preventScroll: true });
  }

  /* ---------------- Sugestão de e-mail ---------------- */

  function mostrarSugestaoEmail(pergunta) {
    var caixa = estado.el.form.querySelector('[data-sugestao="' + pergunta.id + '"]');
    if (!caixa) return;
    var valor = estado.respostas[pergunta.id];
    var sugestao = V.validarEmail(valor) ? V.sugerirEmail(valor) : '';
    caixa.hidden = !sugestao;
    if (sugestao) caixa.querySelector('[data-aplicar-sugestao]').textContent = sugestao;
  }

  function aplicarSugestaoEmail(id) {
    var pergunta = estado.porId[id];
    var caixa = estado.el.form.querySelector('[data-sugestao="' + id + '"]');
    var sugestao = caixa.querySelector('[data-aplicar-sugestao]').textContent;
    escreverValor(pergunta, sugestao);
    estado.respostas[id] = sugestao;
    caixa.hidden = true;
    validarCampo(pergunta, true);
    agendarRascunho();
    var campo = estado.el.form.querySelector('[data-pergunta="' + id + '"]');
    if (campo) campo.focus();
  }

  /* ---------------- Eventos ---------------- */

  function ligarEventos() {
    var form = estado.el.form;
    form.addEventListener('input', aoDigitar);
    form.addEventListener('change', aoMudar);
    form.addEventListener('focusout', aoSairDoCampo);
    form.addEventListener('click', aoClicar);
    form.addEventListener('submit', function (evento) {
      evento.preventDefault();
      continuar();
    });
    estado.el.voltar.addEventListener('click', function () {
      irParaEtapa(estado.etapaAtual - 1);
    });
  }

  function aoDigitar(evento) {
    var alvo = evento.target;
    var id = alvo.getAttribute('data-pergunta') || alvo.getAttribute('data-outro-de');
    if (!id || alvo.type === 'radio' || alvo.type === 'checkbox' || alvo.type === 'file') return;
    var pergunta = estado.porId[id];
    if (alvo.hasAttribute('data-outro-de')) {
      var radioOutro = estado.el.form.querySelector('input[name="' + id + '"][value="' + VALOR_OUTRO + '"]');
      if (radioOutro && !radioOutro.checked) radioOutro.checked = true;
    } else if (MASCARAS[pergunta.tipo]) {
      aplicarMascara(alvo, MASCARAS[pergunta.tipo]);
    }
    if (pergunta.tipo === 'texto-longo') atualizarContador(alvo, pergunta);
    if (pergunta.tipo === 'email') estado.el.form.querySelector('[data-sugestao="' + id + '"]').hidden = true;
    estado.respostas[id] = lerValor(pergunta);
    if (pergunta.papel === 'nascimento') atualizarCondicionais();
    if (temErro(id)) validarCampo(pergunta, true);
    agendarRascunho();
  }

  function aoMudar(evento) {
    var alvo = evento.target;
    if (alvo.type === 'file') {
      var arquivo = alvo.files && alvo.files[0];
      alvo.value = '';
      if (arquivo) tratarArquivo(estado.porId[alvo.getAttribute('data-arquivo')], arquivo);
      return;
    }
    var id = alvo.getAttribute('data-pergunta');
    if (!id || (alvo.type !== 'radio' && alvo.type !== 'checkbox')) return;
    var pergunta = estado.porId[id];
    if (pergunta.tipo === 'escolha') {
      atualizarOutro(pergunta);
      if (alvo.value === VALOR_OUTRO && alvo.checked) {
        var campoOutro = estado.el.form.querySelector('[data-outro-de="' + id + '"]');
        if (campoOutro && !campoOutro.value) campoOutro.focus();
      }
    }
    estado.respostas[id] = lerValor(pergunta);
    if (temErro(id)) validarCampo(pergunta, true);
    agendarRascunho();
  }

  function aoSairDoCampo(evento) {
    var alvo = evento.target;
    var id = alvo.getAttribute && (alvo.getAttribute('data-pergunta') || alvo.getAttribute('data-outro-de'));
    if (!id) return;
    var pergunta = estado.porId[id];
    if (TIPOS_DIGITADOS.indexOf(pergunta.tipo) === -1 && !alvo.hasAttribute('data-outro-de')) return;
    estado.respostas[id] = lerValor(pergunta);
    if (V.limparTexto(alvo.value)) validarCampo(pergunta, true);
    if (pergunta.tipo === 'email') mostrarSugestaoEmail(pergunta);
  }

  function aoClicar(evento) {
    var alvo = evento.target.closest('button');
    if (!alvo) return;
    if (alvo.hasAttribute('data-copiar-pix')) return copiarChavePix(alvo);
    if (alvo.hasAttribute('data-trocar-arquivo')) {
      var entrada = estado.el.form.querySelector('[data-arquivo="' + alvo.getAttribute('data-trocar-arquivo') + '"]');
      if (entrada) entrada.click();
      return;
    }
    if (alvo.hasAttribute('data-aplicar-sugestao')) return aplicarSugestaoEmail(alvo.getAttribute('data-aplicar-sugestao'));
  }

  /* ---------------- Etapas ---------------- */

  function irParaEtapa(indice, opcoes) {
    opcoes = opcoes || {};
    var total = estado.formulario.etapas.length;
    indice = Math.max(0, Math.min(Number(indice) || 0, total - 1));
    estado.etapaAtual = indice;
    estado.el.form.querySelectorAll('[data-etapa]').forEach(function (secao) {
      secao.hidden = Number(secao.getAttribute('data-etapa')) !== indice;
    });
    atualizarIndicador();
    var ultima = indice === total - 1;
    estado.el.voltar.hidden = indice === 0;
    estado.el.continuar.textContent = ultima ? 'Enviar inscrição' : 'Continuar';
    estado.el.continuar.className = 'botao ' + (ultima ? 'botao--dourado' : 'botao--azul');
    agendarRascunho();
    if (opcoes.focar !== false) {
      var titulo = document.getElementById('titulo-etapa-' + indice);
      if (titulo) titulo.focus({ preventScroll: true });
      rolarPara(area);
    }
  }

  function continuar() {
    if (estado.enviando) return;
    var erros = validarEtapa(estado.etapaAtual);
    if (erros.length) {
      focarCampo(erros[0]);
      anunciar(erros.length === 1 ? 'Confira a pergunta destacada.' : 'Confira as ' + erros.length + ' perguntas destacadas.');
      return;
    }
    if (estado.etapaAtual < estado.formulario.etapas.length - 1) irParaEtapa(estado.etapaAtual + 1);
    else enviar();
  }

  /* ---------------- Avisos no topo ---------------- */

  function criarAviso(tipo, titulo, texto, acao) {
    var conteudo = h('div', {}, [h('strong', { text: titulo }), h('p', { text: texto })]);
    if (acao) conteudo.appendChild(acao);
    return h('div', { class: 'alerta alerta--' + tipo, role: tipo === 'erro' ? 'alert' : null }, [conteudo]);
  }

  function mostrarAvisoErro(texto) {
    var antigo = estado.el.avisos.querySelector('[data-aviso-erro]');
    if (antigo) antigo.remove();
    var aviso = criarAviso('erro', 'Não foi possível enviar', texto);
    aviso.setAttribute('data-aviso-erro', '');
    estado.el.avisos.insertBefore(aviso, estado.el.avisos.firstChild);
  }

  function mostrarAvisosIniciais(rascunho) {
    var avisos = estado.el.avisos;
    if (estado.chaveTeste) {
      avisos.appendChild(criarAviso('info', 'Modo de teste',
        'Esta inscrição será gravada como TESTE na planilha e pode ser apagada depois. O formulário fica aberto mesmo fora do prazo.'));
    }
    if (!(estado.edicao.api && estado.edicao.api.url)) {
      avisos.appendChild(criarAviso('info', 'Prévia',
        'A planilha ainda não está conectada: o envio é só simulado e nada é gravado.'));
    }
    var restante = Date.parse(estado.edicao.inscricoes.encerramento) - IFL.agora();
    if (!estado.chaveTeste && restante > 0 && restante < AVISO_ULTIMAS_HORAS) {
      avisos.appendChild(criarAviso('info', 'Últimas horas',
        'As inscrições encerram em ' + IFL.dataLonga(estado.edicao.inscricoes.encerramento) + ', às ' +
        IFL.hora(estado.edicao.inscricoes.encerramento) + '. Envie antes desse horário.'));
    }
    if (rascunho && temRespostas(rascunho.respostas)) {
      var salvo = new Date(rascunho.salvoEm);
      avisos.appendChild(criarAviso('info', 'Continuamos de onde você parou',
        'Recuperamos as respostas salvas neste aparelho em ' + IFL.dataCurta(salvo) + ', às ' + IFL.hora(salvo) + '.' +
        ' O comprovante não fica salvo: se já tinha anexado, anexe de novo na última etapa.'));
    }
    atualizarRodapeRascunho();
  }

  /* ---------------- Rascunho no aparelho ---------------- */

  function chaveRascunho() {
    return 'ifl-ps-' + estado.edicao.edicao + (estado.chaveTeste ? '-teste' : '') + '-rascunho';
  }

  function temRespostas(respostas) {
    return Object.keys(respostas || {}).some(function (id) {
      var valor = respostas[id];
      return valor === true || (typeof valor === 'string' && valor.trim() !== '') || (Array.isArray(valor) && valor.length > 0);
    });
  }

  var temporizadorRascunho = null;

  function agendarRascunho() {
    clearTimeout(temporizadorRascunho);
    temporizadorRascunho = setTimeout(salvarRascunho, 400);
  }

  function salvarRascunho() {
    if (estado.tela !== 'formulario') return;
    var dados = {
      versaoFormulario: estado.formulario.versao,
      salvoEm: Date.now(),
      etapa: estado.etapaAtual,
      respostas: estado.respostas,
      idEnvio: estado.idEnvio,
      iniciadoEm: estado.iniciadoEm
    };
    if (gravarLocal(chaveRascunho(), JSON.stringify(dados))) estado.salvoEm = dados.salvoEm;
    atualizarRodapeRascunho();
  }

  function restaurarRascunho() {
    var bruto = lerLocal(chaveRascunho());
    if (!bruto) return null;
    var dados = null;
    try { dados = JSON.parse(bruto); } catch (erro) { dados = null; }
    if (!dados || !dados.respostas || !dados.salvoEm || Date.now() - dados.salvoEm > VALIDADE_RASCUNHO) {
      apagarLocal(chaveRascunho());
      return null;
    }
    estado.respostas = {};
    Object.keys(dados.respostas).forEach(function (id) {
      var pergunta = estado.porId[id];
      if (!pergunta || pergunta.tipo === 'arquivo') return;
      estado.respostas[id] = dados.respostas[id];
      escreverValor(pergunta, dados.respostas[id]);
    });
    estado.idEnvio = dados.idEnvio || '';
    estado.iniciadoEm = dados.iniciadoEm || 0;
    estado.salvoEm = dados.salvoEm;
    return dados;
  }

  function atualizarRodapeRascunho() {
    var rodape = estado.el.rascunho;
    if (!rodape) return;
    rodape.textContent = '';
    if (!temRespostas(estado.respostas)) {
      rodape.textContent = 'Suas respostas ficam salvas apenas neste aparelho até o envio.';
      return;
    }
    var horario = estado.salvoEm ? ' às ' + IFL.hora(new Date(estado.salvoEm)) : '';
    rodape.appendChild(document.createTextNode('Respostas salvas neste aparelho' + horario + '. Usando um aparelho compartilhado? '));
    var botao = h('button', { type: 'button', class: 'botao botao--link', text: 'Apagar respostas salvas' });
    botao.addEventListener('click', function () {
      if (botao.getAttribute('data-confirmar') !== 'sim') {
        botao.setAttribute('data-confirmar', 'sim');
        botao.textContent = 'Toque de novo para apagar tudo';
        return;
      }
      apagarTudo();
    });
    rodape.appendChild(botao);
  }

  function apagarRascunho() {
    clearTimeout(temporizadorRascunho);
    apagarLocal(chaveRascunho());
  }

  function liberarArquivo() {
    if (estado.arquivo && estado.arquivo.previa) URL.revokeObjectURL(estado.arquivo.previa);
    estado.arquivo = null;
  }

  function apagarTudo() {
    apagarRascunho();
    liberarArquivo();
    estado.respostas = {};
    estado.idEnvio = '';
    estado.iniciadoEm = 0;
    estado.salvoEm = 0;
    estado.tela = '';
    mostrarFormulario();
    focarTitulo(area);
  }

  /* ---------------- Comprovante ---------------- */

  function lerComoBase64(arquivo) {
    return new Promise(function (resolver, rejeitar) {
      var leitor = new FileReader();
      leitor.onload = function () {
        var resultado = String(leitor.result || '');
        resolver(resultado.slice(resultado.indexOf(',') + 1));
      };
      leitor.onerror = function () { rejeitar(leitor.error); };
      leitor.readAsDataURL(arquivo);
    });
  }

  /* Fotos muito grandes são reduzidas no próprio aparelho para o envio ficar rápido. */
  function comprimirImagem(arquivo) {
    return new Promise(function (resolver) {
      var endereco = URL.createObjectURL(arquivo);
      var imagem = new Image();
      imagem.onload = function () {
        var escala = Math.min(1, DIMENSAO_MAXIMA / Math.max(imagem.naturalWidth, imagem.naturalHeight));
        var largura = Math.max(1, Math.round(imagem.naturalWidth * escala));
        var altura = Math.max(1, Math.round(imagem.naturalHeight * escala));
        var tela = document.createElement('canvas');
        tela.width = largura;
        tela.height = altura;
        var contexto = tela.getContext('2d');
        contexto.fillStyle = '#ffffff';
        contexto.fillRect(0, 0, largura, altura);
        contexto.drawImage(imagem, 0, 0, largura, altura);
        tela.toBlob(function (blob) {
          URL.revokeObjectURL(endereco);
          if (!blob || blob.size >= arquivo.size) return resolver(arquivo);
          var nome = arquivo.name.replace(/\.[^.]+$/, '') + '.jpg';
          try {
            resolver(new File([blob], nome, { type: 'image/jpeg' }));
          } catch (erro) {
            blob.name = nome;
            resolver(blob);
          }
        }, 'image/jpeg', 0.85);
      };
      imagem.onerror = function () {
        URL.revokeObjectURL(endereco);
        resolver(arquivo);
      };
      imagem.src = endereco;
    });
  }

  function tratarArquivo(pergunta, arquivo) {
    var status = estado.el.form.querySelector('[data-arquivo-status]');
    limparErro(pergunta.id);
    var extensao = V.extensaoAceita(arquivo.type, arquivo.name);
    if (!extensao) {
      mostrarErro(pergunta.id, 'Envie uma imagem (JPG, PNG, WEBP ou HEIC) ou um PDF.');
      return;
    }
    status.textContent = 'Preparando o arquivo…';
    var preparo = (extensao === 'jpg' || extensao === 'png' || extensao === 'webp') && arquivo.size > COMPRIMIR_ACIMA_DE
      ? comprimirImagem(arquivo)
      : Promise.resolve(arquivo);
    preparo.then(function (final) {
      var nome = final.name || arquivo.name;
      var extensaoFinal = V.extensaoAceita(final.type, nome) || extensao;
      var tipo = final.type || MIME_POR_EXTENSAO[extensaoFinal] || '';
      var erro = V.validarArquivo({ nome: nome, tipo: tipo, tamanho: final.size }, LIMITE_ARQUIVO);
      if (erro) {
        status.textContent = '';
        mostrarErro(pergunta.id, erro);
        return null;
      }
      return lerComoBase64(final).then(function (base64) {
        liberarArquivo();
        var ehImagem = /^image\//.test(tipo);
        estado.arquivo = {
          nome: nome,
          tipo: tipo,
          tamanho: final.size,
          extensao: extensaoFinal,
          base64: base64,
          previa: ehImagem ? URL.createObjectURL(final) : ''
        };
        status.textContent = 'Comprovante anexado: ' + nome + '.';
        mostrarAnexo();
        limparErro(pergunta.id);
      });
    }).catch(function () {
      status.textContent = '';
      mostrarErro(pergunta.id, 'Não foi possível ler este arquivo. Tente outro, como um print do comprovante.');
    });
  }

  function mostrarAnexo() {
    var form = estado.el.form;
    var anexo = form.querySelector('[data-anexo]');
    var areaArquivo = form.querySelector('[data-arquivo-area]');
    if (!anexo) return;
    if (!estado.arquivo) {
      anexo.hidden = true;
      areaArquivo.hidden = false;
      return;
    }
    var miniatura = anexo.querySelector('[data-miniatura]');
    miniatura.textContent = '';
    if (estado.arquivo.previa) {
      var imagem = h('img', { src: estado.arquivo.previa, alt: 'Prévia do comprovante anexado' });
      imagem.addEventListener('error', function () {
        miniatura.textContent = '';
        miniatura.appendChild(icone('arquivo'));
      });
      miniatura.appendChild(imagem);
    } else {
      miniatura.appendChild(icone('arquivo'));
    }
    anexo.querySelector('[data-anexo-nome]').textContent = estado.arquivo.nome;
    anexo.querySelector('[data-anexo-info]').textContent =
      estado.arquivo.extensao.toUpperCase() + ' · ' + formatarTamanho(estado.arquivo.tamanho) + ' · confira se é o comprovante certo';
    anexo.hidden = false;
    areaArquivo.hidden = true;
  }

  function copiarChavePix(botao) {
    var chave = estado.edicao.taxa.chavePix;
    var texto = botao.querySelector('[data-copiar-texto]');
    function concluir(mensagem) {
      texto.textContent = mensagem;
      anunciar(mensagem);
      setTimeout(function () { texto.textContent = 'Copiar chave'; }, 2500);
    }
    function selecionar() {
      var codigo = estado.el.form.querySelector('[data-chave-pix]');
      var faixa = document.createRange();
      faixa.selectNodeContents(codigo);
      var selecao = window.getSelection();
      selecao.removeAllRanges();
      selecao.addRange(faixa);
      concluir('Chave selecionada: copie com o menu do aparelho');
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(chave).then(function () { concluir('Chave copiada!'); }, selecionar);
    } else {
      selecionar();
    }
  }

  /* =================================================================
     Envio
     ================================================================= */

  function montarEnvio() {
    var contexto = contextoAtual();
    var respostas = {};
    estado.perguntas.forEach(function (pergunta) {
      if (!V.perguntaRespondivel(pergunta) || pergunta.tipo === 'arquivo') return;
      if (!V.perguntaVisivel(pergunta, contexto)) return;
      respostas[pergunta.id] = lerValor(pergunta);
    });
    var anexo = estado.arquivo;
    return {
      tipo: 'inscricao',
      edicao: estado.edicao.edicao,
      versaoFormulario: estado.formulario.versao,
      idEnvio: estado.idEnvio,
      chaveTeste: estado.chaveTeste || '',
      respostas: respostas,
      comprovante: anexo ? { nome: anexo.nome, tipo: anexo.tipo, tamanho: anexo.tamanho, conteudo: anexo.base64 } : null,
      origem: window.IFLOrigem ? window.IFLOrigem.ler() : null,
      website: estado.el.armadilha ? estado.el.armadilha.value : '',
      segundosPreenchendo: Math.round((Date.now() - (estado.iniciadoEm || Date.now())) / 1000)
    };
  }

  function mostrarTela(id) {
    if (estado.el.tela) estado.el.tela.remove();
    var conteudo = IFL.clonarModelo(id);
    IFL.preencher(conteudo, estado.edicao);
    var tela = h('div', { 'data-tela-extra': true });
    tela.appendChild(conteudo);
    estado.el.raiz.hidden = true;
    area.appendChild(tela);
    estado.el.tela = tela;
    focarTitulo(tela);
    return tela;
  }

  function voltarAoFormulario() {
    if (estado.el.tela) estado.el.tela.remove();
    estado.el.tela = null;
    estado.el.raiz.hidden = false;
  }

  var mensagensEnvio = [
    [0, 'Enviando suas respostas…'],
    [4000, 'Enviando o comprovante…'],
    [12000, 'Registrando sua inscrição na planilha…'],
    [30000, 'Está demorando mais que o normal, mas continua enviando. Não feche a página.']
  ];

  function mostrarEnviando() {
    var tela = mostrarTela('modelo-tela-enviando');
    var texto = tela.querySelector('[data-enviando-texto]');
    var inicio = Date.now();
    var temporizador = setInterval(function () {
      if (!tela.isConnected) return clearInterval(temporizador);
      var decorrido = Date.now() - inicio;
      mensagensEnvio.forEach(function (par) { if (decorrido >= par[0]) texto.textContent = par[1]; });
    }, 1000);
  }

  function enviar() {
    for (var indice = 0; indice < estado.formulario.etapas.length; indice++) {
      var erros = validarEtapa(indice);
      if (erros.length) {
        irParaEtapa(indice);
        focarCampo(erros[0]);
        anunciar('Falta corrigir uma resposta nesta etapa.');
        return;
      }
    }
    var dados = montarEnvio();
    estado.enviando = true;
    salvarRascunho();
    mostrarEnviando();
    var envio = estado.edicao.api && estado.edicao.api.url ? enviarParaPlanilha(dados) : simularEnvio(dados);
    envio
      .then(function (resposta) {
        estado.enviando = false;
        tratarResposta(resposta, dados);
      })
      .catch(function (erro) {
        estado.enviando = false;
        if (window.console) window.console.error(erro);
        mostrarFalha('Não conseguimos confirmar o envio',
          'A conexão falhou ou demorou demais. Confira sua internet e toque em "Tentar de novo". ' +
          'Se a inscrição já tiver sido registrada, o sistema reconhece e mostra o mesmo número, sem duplicar.');
      });
  }

  function enviarParaPlanilha(dados) {
    var controle = typeof AbortController === 'function' ? new AbortController() : null;
    var limite = setTimeout(function () { if (controle) controle.abort(); }, TEMPO_LIMITE_ENVIO);
    return fetch(estado.edicao.api.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(dados),
      redirect: 'follow',
      signal: controle ? controle.signal : undefined
    }).then(function (resposta) {
      clearTimeout(limite);
      return resposta.text().then(function (texto) {
        try {
          return JSON.parse(texto);
        } catch (erro) {
          throw new Error('Resposta inesperada do servidor (' + resposta.status + ').');
        }
      });
    }, function (erro) {
      clearTimeout(limite);
      throw erro;
    });
  }

  function simularEnvio(dados) {
    return new Promise(function (resolver) {
      setTimeout(function () {
        resolver({
          ok: true,
          simulado: true,
          numero: 'PS' + String(estado.edicao.edicao).slice(-2) + '-0000',
          nome: dados.respostas[(estado.porPapel.nome || {}).id] || '',
          email: dados.respostas[(estado.porPapel.email || {}).id] || '',
          emailEnviado: false
        });
      }, 1800);
    });
  }

  function tratarResposta(resposta, dados) {
    if (resposta && resposta.ok) {
      if (!resposta.simulado && !resposta.teste) avisarMedicaoDoEnvio();
      return mostrarSucesso(resposta, dados);
    }
    var codigo = resposta && resposta.codigo;
    var mensagem = (resposta && resposta.mensagem) || 'Algo deu errado ao registrar sua inscrição.';

    if (codigo === 'PRAZO_ENCERRADO') {
      apagarRascunho();
      return mostrarEncerrado();
    }
    if (codigo === 'VALIDACAO' || codigo === 'CPF_DUPLICADO' || codigo === 'ARQUIVO') {
      voltarAoFormulario();
      var campos = resposta.campos || {};
      if (codigo === 'CPF_DUPLICADO' && !Object.keys(campos).length && estado.porPapel.cpf) campos[estado.porPapel.cpf.id] = mensagem;
      if (codigo === 'ARQUIVO' && !Object.keys(campos).length && estado.porPapel.comprovante) campos[estado.porPapel.comprovante.id] = mensagem;
      var primeiro = null;
      estado.perguntas.forEach(function (pergunta) {
        if (!campos[pergunta.id]) return;
        mostrarErro(pergunta.id, campos[pergunta.id]);
        if (!primeiro) primeiro = pergunta.id;
      });
      mostrarAvisoErro(mensagem);
      if (primeiro) {
        irParaEtapa(estado.etapaDe[primeiro], { focar: false });
        focarCampo(primeiro);
      } else {
        rolarPara(area);
      }
      return;
    }
    mostrarFalha('Não foi possível enviar', mensagem);
  }

  /*
   * Só quando a planilha confirma a inscrição: conversão "Lead PS" do pixel da Meta
   * (assets/js/pixel-meta-formulario.js) e evento "inscricao_concluida" do Google Analytics
   * (assets/js/analytics-formulario.js). Eles recebem apenas o aviso de que houve um envio, sem as respostas.
   */
  function avisarMedicaoDoEnvio() {
    [
      function () { if (window.IFLPixelMeta) window.IFLPixelMeta.envioConfirmado(); },
      function () { if (window.IFLAnalytics) window.IFLAnalytics.inscricaoConcluida(); }
    ].forEach(function (avisar) {
      try {
        avisar();
      } catch (erro) {
        /* A inscrição já deu certo: uma falha na medição não pode atrapalhar a confirmação. */
      }
    });
  }

  function mostrarFalha(titulo, mensagem) {
    var tela = mostrarTela('modelo-tela-erro-envio');
    tela.querySelector('[data-erro-titulo]').textContent = titulo;
    tela.querySelector('[data-erro-mensagem]').textContent = mensagem;
    tela.querySelector('[data-tentar-novamente]').addEventListener('click', function () {
      voltarAoFormulario();
      enviar();
    });
    tela.querySelector('[data-revisar]').addEventListener('click', function () {
      voltarAoFormulario();
      irParaEtapa(0);
    });
  }

  function mostrarSucesso(resposta, dados) {
    var nomeInformado = dados.respostas[(estado.porPapel.nome || {}).id];
    var email = resposta.email || dados.respostas[(estado.porPapel.email || {}).id] || '';
    apagarRascunho();
    liberarArquivo();
    estado.respostas = {};
    estado.idEnvio = '';
    estado.iniciadoEm = 0;
    estado.tela = 'sucesso';
    mostrarModelo('modelo-tela-sucesso', true);
    area.querySelector('[data-sucesso-nome]').textContent = primeiroNome(resposta.nome || nomeInformado) || 'candidato';
    area.querySelector('[data-sucesso-numero]').textContent = resposta.numero;
    var convite = area.querySelector('[data-convite-comunidade]');
    var naComunidade = dados.respostas[(estado.porPapel.comunidade || {}).id];
    if (convite && /^sim\b/i.test(String(naComunidade || '').trim())) convite.remove();
    var aviso = area.querySelector('[data-sucesso-email]');
    if (resposta.simulado) {
      aviso.textContent = 'Prévia: nada foi gravado. Com a planilha conectada, aqui aparece o número real e o candidato recebe um e-mail de confirmação.';
    } else if (resposta.emailEnviado) {
      aviso.textContent = 'Enviamos uma confirmação para ' + email + '. Se não encontrar, procure na caixa de spam.';
    } else {
      aviso.textContent = 'A confirmação por e-mail será enviada para ' + email + ' nas próximas horas.';
    }
    if (resposta.teste) {
      area.querySelector('.tela').insertBefore(
        criarAviso('info', 'Inscrição de teste', 'Ela foi gravada como TESTE e pode ser apagada pela diretoria.'),
        area.querySelector('.tela').firstChild
      );
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
