/* =====================================================================
   IFL Jovem BH · Formulário da comunidade do WhatsApp (comunidade.html)

   As perguntas são as do Google Forms da comunidade, copiadas em
   config/comunidade.json pelo "npm run comunidade". No envio, a planilha repassa
   as respostas ao próprio Google Forms: a resposta entra na lista da comunidade e
   a automação do Google Forms manda a mensagem no WhatsApp, como se a pessoa
   tivesse preenchido lá. A mensagem de confirmação também é a do Google Forms.

   Se o Google Forms estiver fechado, a planilha guarda a resposta e a entrega
   depois: a pessoa vê a mesma confirmação. Numa falha passageira (conexão, Google
   ou planilha), a página tenta de novo sozinha. Só se nada der certo ela mostra
   um erro, com o link do Google Forms (links.comunidadeWhatsapp em
   config/edicao.json).

   Para voltar a usar só o Google Forms, deixe links.comunidadeSite vazio: os
   botões do site voltam a abrir o Google Forms e esta página passa a encaminhar
   para ele.
   ===================================================================== */
(function () {
  'use strict';

  var V = window.IFLValidacao;
  var IFL = window.IFL;

  var VALOR_OUTRO = '__outro__';
  var TEMPO_LIMITE_ENVIO = 60000;
  /* Esperas entre uma tentativa e outra. Fila: a planilha pediu um tempo (muitos envios, ou o anterior ainda em andamento). */
  var ESPERAS_FALHA = [2000, 5000, 12000, 20000];
  var ESPERAS_FILA = [15000, 25000, 40000];
  var ESPERAS_POR_CODIGO = { ERRO_INTERNO: ESPERAS_FALHA, GOOGLE_FORMS: ESPERAS_FALHA, LIMITE: ESPERAS_FILA, OCUPADO: ESPERAS_FILA };
  var TEMPO_TOTAL_TENTATIVAS = 150000;
  var ESPERA_CONFERENCIA = 1500;
  /* CPF e WhatsApp: o Google Forms pede "apenas números"; o campo tira o resto enquanto a pessoa digita. */
  var SO_NUMEROS = { cpf: 11, telefone: 13 };
  var ATRIBUTOS_POR_TIPO = {
    texto: { type: 'text' },
    email: { type: 'email', inputmode: 'email', spellcheck: 'false', autocapitalize: 'none' },
    telefone: { type: 'tel', inputmode: 'numeric' },
    cpf: { type: 'text', inputmode: 'numeric', autocomplete: 'off' },
    data: { type: 'text', inputmode: 'numeric', placeholder: 'dd/mm/aaaa', autocomplete: 'off' }
  };

  var area = document.getElementById('area-comunidade');
  var prefereMenosMovimento = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var estado = {
    edicao: null,
    copia: null,
    perguntas: [],
    idEnvio: '',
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

  function gerarId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    var bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.prototype.map.call(bytes, function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
  }

  function linhas(texto) {
    return String(texto || '').split('\n').map(function (linha) { return linha.trim(); }).filter(Boolean);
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

  /* Parágrafo com os endereços (https://…) transformados em links. */
  function paragrafoComLinks(texto) {
    var paragrafo = h('p');
    String(texto).split(/(https?:\/\/[^\s<>"]+)/).forEach(function (parte, indice) {
      if (!parte) return;
      if (indice % 2) paragrafo.appendChild(h('a', { href: parte, target: '_blank', rel: 'noopener', text: parte }));
      else paragrafo.appendChild(document.createTextNode(parte));
    });
    return paragrafo;
  }

  /* =================================================================
     Telas
     ================================================================= */

  function mostrarModelo(id, focar) {
    var conteudo = IFL.clonarModelo(id);
    if (estado.edicao) IFL.preencher(conteudo, estado.edicao);
    area.textContent = '';
    area.appendChild(conteudo);
    if (focar) {
      var titulo = area.querySelector('h1');
      if (titulo) titulo.focus({ preventScroll: true });
      rolarPara(area);
    }
  }

  /* Tela por cima do formulário (enviando, falha), sem perder o que já foi preenchido. */
  function mostrarTela(id) {
    if (estado.el.tela) estado.el.tela.remove();
    var conteudo = IFL.clonarModelo(id);
    IFL.preencher(conteudo, estado.edicao);
    var tela = h('div', { 'data-tela-extra': true });
    tela.appendChild(conteudo);
    estado.el.raiz.hidden = true;
    area.appendChild(tela);
    estado.el.tela = tela;
    var titulo = tela.querySelector('h1');
    if (titulo) titulo.focus({ preventScroll: true });
    rolarPara(area);
    return tela;
  }

  function voltarAoFormulario() {
    if (estado.el.tela) estado.el.tela.remove();
    estado.el.tela = null;
    estado.el.raiz.hidden = false;
  }

  function iniciar() {
    Promise.all([IFL.pronto, IFL.carregarJSON('config/comunidade.json')])
      .then(function (resultado) {
        estado.edicao = resultado[0];
        estado.copia = resultado[1] || {};
        var links = estado.edicao.links || {};
        var perguntas = estado.copia.perguntas || [];
        if (!links.comunidadeSite || !perguntas.length || (estado.copia.naoSuportados || []).length) return irParaGoogleForms();
        mostrarFormulario();
        setTimeout(pedirConferencia, ESPERA_CONFERENCIA);
      })
      .catch(function (erro) {
        if (window.console) window.console.error(erro);
        mostrarModelo('modelo-tela-erro-carregar');
        var botao = area.querySelector('[data-recarregar]');
        if (botao) botao.addEventListener('click', function () { window.location.reload(); });
      });
  }

  /* O formulário está só no Google Forms: encaminha para lá. */
  function irParaGoogleForms() {
    mostrarModelo('modelo-tela-google', true);
    var destino = (estado.edicao.links || {}).comunidadeWhatsapp;
    if (destino) window.location.replace(destino);
  }

  /*
   * A cada visita, a planilha confere se o Google Forms está aberto: se não estiver, avisa a
   * diretoria antes mesmo de alguém enviar; se voltou, entrega o que ficou guardado. A página não
   * espera a resposta nem mostra nada.
   */
  function pedirConferencia() {
    var url = estado.edicao.api && estado.edicao.api.url;
    if (!url) return;
    fetch(url + (url.indexOf('?') === -1 ? '?' : '&') + 'acao=comunidade', { cache: 'no-store' }).catch(function () { /* fica para a próxima visita */ });
  }

  /* =================================================================
     Formulário
     ================================================================= */

  function mostrarFormulario() {
    mostrarModelo('modelo-formulario-comunidade');
    var raiz = h('div', { 'data-raiz-formulario': true });
    while (area.firstChild) raiz.appendChild(area.firstChild);
    area.appendChild(raiz);
    estado.el = {
      raiz: raiz,
      form: raiz.querySelector('[data-formulario]'),
      avisos: raiz.querySelector('[data-avisos]'),
      anuncio: h('p', { class: 'oculto-visualmente', 'aria-live': 'polite' }),
      tela: null
    };
    raiz.appendChild(estado.el.anuncio);

    raiz.querySelector('[data-titulo]').textContent = estado.copia.titulo || 'Entre na comunidade';
    var descricao = raiz.querySelector('[data-descricao]');
    linhas(estado.copia.descricao).forEach(function (linha) { descricao.appendChild(h('p', { text: linha })); });

    estado.perguntas = estado.copia.perguntas.filter(function (pergunta) { return pergunta.tipo !== 'aviso' || pergunta.rotulo; });
    var lista = raiz.querySelector('[data-perguntas]');
    estado.perguntas.forEach(function (pergunta) { lista.appendChild(criarCampo(pergunta)); });
    ligarEventos();
    estado.idEnvio = gerarId();
  }

  function rotulo(pergunta) {
    var fragmento = document.createDocumentFragment();
    fragmento.appendChild(document.createTextNode(pergunta.rotulo));
    if (pergunta.obrigatoria) {
      fragmento.appendChild(h('span', { class: 'obrigatorio', 'aria-hidden': 'true', text: ' *' }));
      fragmento.appendChild(h('span', { class: 'oculto-visualmente', text: ' (obrigatória)' }));
    } else {
      fragmento.appendChild(h('span', { class: 'campo__opcional', text: '(opcional)' }));
    }
    return fragmento;
  }

  function ajudaDe(pergunta, idBase) {
    if (!pergunta.ajuda) return null;
    var caixa = h('div', { class: 'campo__ajuda', id: idBase + '-ajuda' });
    linhas(pergunta.ajuda).forEach(function (linha, indice) {
      if (indice) caixa.appendChild(h('br'));
      caixa.appendChild(document.createTextNode(linha));
    });
    return caixa;
  }

  function descritoPor(pergunta, idBase) {
    return (pergunta.ajuda ? idBase + '-ajuda ' : '') + idBase + '-erro';
  }

  function criarCampo(pergunta) {
    if (pergunta.tipo === 'aviso') {
      var aviso = h('div', { class: 'campo campo--aviso' }, [h('h2', { text: pergunta.rotulo })]);
      linhas(pergunta.ajuda).forEach(function (linha) { aviso.appendChild(h('p', { text: linha })); });
      return aviso;
    }
    if (pergunta.tipo === 'escolha') return pergunta.lista ? criarLista(pergunta) : criarEscolha(pergunta);
    return criarCampoDigitado(pergunta);
  }

  function criarCampoDigitado(pergunta) {
    var idBase = 'campo-' + pergunta.id;
    var longo = pergunta.tipo === 'texto-longo';
    var atributos = {
      id: idBase,
      class: 'entrada',
      name: pergunta.id,
      'data-pergunta': pergunta.id,
      'aria-required': pergunta.obrigatoria ? 'true' : null,
      'aria-describedby': descritoPor(pergunta, idBase)
    };
    if (!longo) {
      var base = ATRIBUTOS_POR_TIPO[pergunta.tipo] || ATRIBUTOS_POR_TIPO.texto;
      Object.keys(base).forEach(function (nome) { atributos[nome] = base[nome]; });
    }
    if (pergunta.autocompletar) atributos.autocomplete = pergunta.autocompletar;
    if (pergunta.papel === 'nome') atributos.autocapitalize = 'words';
    if (!SO_NUMEROS[pergunta.tipo] && pergunta.tipo !== 'data') atributos.maxlength = V.limiteDe(pergunta);
    if (longo) atributos.rows = 5;

    var campo = h(longo ? 'textarea' : 'input', atributos);
    var label = h('label', { for: idBase });
    label.appendChild(rotulo(pergunta));
    return h('div', { class: 'campo', 'data-campo': pergunta.id }, [
      label,
      ajudaDe(pergunta, idBase),
      campo,
      h('p', { class: 'campo__erro', id: idBase + '-erro', hidden: true })
    ]);
  }

  function criarEscolha(pergunta) {
    var idBase = 'campo-' + pergunta.id;
    var tipoEntrada = pergunta.multipla ? 'checkbox' : 'radio';
    var legenda = h('legend');
    legenda.appendChild(rotulo(pergunta));
    var opcoes = h('div', { class: 'opcoes' });
    (pergunta.opcoes || []).forEach(function (texto, indice) {
      var idOpcao = idBase + '-' + indice;
      opcoes.appendChild(h('label', { class: 'opcao', for: idOpcao }, [
        h('input', { type: tipoEntrada, id: idOpcao, name: pergunta.id, value: texto, 'data-pergunta': pergunta.id }),
        h('span', { class: 'opcao__texto', text: texto })
      ]));
    });
    if (pergunta.permiteOutro) {
      opcoes.appendChild(h('label', { class: 'opcao', for: idBase + '-outro' }, [
        h('input', { type: tipoEntrada, id: idBase + '-outro', name: pergunta.id, value: VALOR_OUTRO, 'data-pergunta': pergunta.id }),
        h('span', { class: 'opcao__texto', text: 'Outro' })
      ]));
      opcoes.appendChild(h('div', { class: 'opcao__outro', 'data-caixa-outro': pergunta.id, hidden: true }, [
        h('label', { class: 'oculto-visualmente', for: idBase + '-outro-texto', text: 'Escreva sua resposta para “Outro”' }),
        h('input', { type: 'text', id: idBase + '-outro-texto', class: 'entrada', 'data-outro-de': pergunta.id, maxlength: V.LIMITE_OUTRO, placeholder: 'Escreva aqui' })
      ]));
    }
    return h('fieldset', { class: 'campo', 'data-campo': pergunta.id, id: idBase, 'aria-describedby': descritoPor(pergunta, idBase) }, [
      legenda,
      ajudaDe(pergunta, idBase),
      opcoes,
      h('p', { class: 'campo__erro', id: idBase + '-erro', hidden: true })
    ]);
  }

  /* Lista suspensa do Google Forms. */
  function criarLista(pergunta) {
    var idBase = 'campo-' + pergunta.id;
    var lista = h('select', {
      id: idBase,
      class: 'entrada',
      name: pergunta.id,
      'data-pergunta': pergunta.id,
      'aria-required': pergunta.obrigatoria ? 'true' : null,
      'aria-describedby': descritoPor(pergunta, idBase)
    }, [h('option', { value: '', text: 'Escolha' })]);
    (pergunta.opcoes || []).forEach(function (texto) { lista.appendChild(h('option', { value: texto, text: texto })); });
    var label = h('label', { for: idBase });
    label.appendChild(rotulo(pergunta));
    return h('div', { class: 'campo', 'data-campo': pergunta.id }, [
      label,
      ajudaDe(pergunta, idBase),
      lista,
      h('p', { class: 'campo__erro', id: idBase + '-erro', hidden: true })
    ]);
  }

  /* ---------------- Valores ---------------- */

  function lerValor(pergunta) {
    var form = estado.el.form;
    if (pergunta.tipo === 'escolha' && !pergunta.lista) {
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

  function lerRespostas() {
    var respostas = {};
    estado.perguntas.forEach(function (pergunta) {
      if (pergunta.tipo !== 'aviso') respostas[pergunta.id] = lerValor(pergunta);
    });
    return respostas;
  }

  function atualizarOutro(pergunta) {
    var caixa = estado.el.form.querySelector('[data-caixa-outro="' + pergunta.id + '"]');
    if (!caixa) return;
    var opcao = estado.el.form.querySelector('input[name="' + pergunta.id + '"][value="' + VALOR_OUTRO + '"]');
    caixa.hidden = !(opcao && opcao.checked);
  }

  /* ---------------- Validação ---------------- */

  function campoDe(id) {
    return estado.el.form.querySelector('[data-campo="' + id + '"]');
  }

  function mostrarErro(id, mensagem) {
    var campo = campoDe(id);
    var erro = document.getElementById('campo-' + id + '-erro');
    if (!campo || !erro) return;
    campo.classList.add('campo--erro');
    erro.textContent = mensagem;
    erro.hidden = false;
    campo.querySelectorAll('[data-pergunta]').forEach(function (controle) { controle.setAttribute('aria-invalid', 'true'); });
  }

  function limparErro(id) {
    var campo = campoDe(id);
    var erro = document.getElementById('campo-' + id + '-erro');
    if (!campo || !erro) return;
    campo.classList.remove('campo--erro');
    erro.textContent = '';
    erro.hidden = true;
    campo.querySelectorAll('[data-pergunta]').forEach(function (controle) { controle.removeAttribute('aria-invalid'); });
  }

  function temErro(id) {
    var campo = campoDe(id);
    return Boolean(campo && campo.classList.contains('campo--erro'));
  }

  /* Devolve a mensagem de erro ('' se estiver certo). Com "mostrar", destaca o campo. */
  function validarCampo(pergunta, mostrar) {
    var mensagem = V.validarResposta(pergunta, lerValor(pergunta), { hoje: IFL.hojeEmBrasilia() });
    if (mensagem && mostrar) mostrarErro(pergunta.id, mensagem);
    if (!mensagem) limparErro(pergunta.id);
    return mensagem;
  }

  function focarCampo(id) {
    var campo = campoDe(id);
    if (!campo) return;
    var controle = campo.querySelector('input:checked, input:not([type="hidden"]), textarea, select');
    rolarPara(campo, 'center');
    if (controle) controle.focus({ preventScroll: true });
  }

  /* ---------------- Eventos ---------------- */

  function perguntaDoEvento(evento) {
    var alvo = evento.target;
    var id = alvo.getAttribute('data-pergunta') || alvo.getAttribute('data-outro-de');
    if (!id) return null;
    for (var i = 0; i < estado.perguntas.length; i++) if (estado.perguntas[i].id === id) return estado.perguntas[i];
    return null;
  }

  function ligarEventos() {
    var form = estado.el.form;
    form.addEventListener('input', function (evento) {
      var pergunta = perguntaDoEvento(evento);
      if (!pergunta) return;
      var campo = evento.target;
      if (SO_NUMEROS[pergunta.tipo]) {
        var digitos = V.somenteDigitos(campo.value).slice(0, SO_NUMEROS[pergunta.tipo]);
        if (digitos !== campo.value) campo.value = digitos;
      } else if (pergunta.tipo === 'data') {
        var formatado = V.formatarData(campo.value);
        if (formatado !== campo.value) campo.value = formatado;
      }
      if (temErro(pergunta.id)) validarCampo(pergunta, false);
    });
    form.addEventListener('change', function (evento) {
      var pergunta = perguntaDoEvento(evento);
      if (!pergunta) return;
      if (pergunta.tipo === 'escolha') {
        atualizarOutro(pergunta);
        if (evento.target.value === VALOR_OUTRO && evento.target.checked) {
          var outro = form.querySelector('[data-outro-de="' + pergunta.id + '"]');
          if (outro) outro.focus();
        }
        if (temErro(pergunta.id) || pergunta.lista) validarCampo(pergunta, temErro(pergunta.id));
      }
    });
    form.addEventListener('focusout', function (evento) {
      var pergunta = perguntaDoEvento(evento);
      if (!pergunta || pergunta.tipo === 'escolha') return;
      var valor = lerValor(pergunta);
      if (String(valor).trim()) validarCampo(pergunta, true);
    });
    form.addEventListener('submit', function (evento) {
      evento.preventDefault();
      enviar();
    });
  }

  /* =================================================================
     Envio
     ================================================================= */

  function enviar() {
    if (estado.enviando) return;
    var primeiro = null;
    estado.perguntas.forEach(function (pergunta) {
      if (pergunta.tipo === 'aviso') return;
      if (validarCampo(pergunta, true) && !primeiro) primeiro = pergunta.id;
    });
    if (primeiro) {
      focarCampo(primeiro);
      anunciar('Falta corrigir uma resposta.');
      return;
    }
    var aviso = estado.el.avisos.querySelector('[data-aviso-erro]');
    if (aviso) aviso.remove();
    if (!estado.idEnvio) estado.idEnvio = gerarId();
    var dados = {
      tipo: 'comunidade',
      assinatura: estado.copia.assinatura,
      idEnvio: estado.idEnvio,
      chaveTeste: IFL.chaveTeste(),
      respostas: lerRespostas()
    };
    estado.enviando = true;
    mostrarTela('modelo-tela-enviando');
    var envio = estado.edicao.api && estado.edicao.api.url ? enviarComInsistencia(dados) : simularEnvio();
    envio
      .then(function (resposta) {
        estado.enviando = false;
        tratarResposta(resposta);
      })
      .catch(function (erro) {
        estado.enviando = false;
        if (window.console) window.console.error(erro);
        mostrarFalha('Não conseguimos confirmar o envio',
          'A conexão falhou ou demorou demais. Toque em "Tentar de novo": se a resposta já tiver chegado, ela não é enviada duas vezes. ' +
          'Se preferir, preencha pelo formulário do Google.');
      });
  }

  /*
   * Numa falha passageira, espera um pouco e tenta de novo, com a tela "Enviando…" aberta. O idEnvio
   * é o mesmo em todas as tentativas: se uma delas já tiver chegado, a planilha não repete o envio.
   */
  function enviarComInsistencia(dados) {
    var inicio = Date.now();
    var tentativas = 0;

    function tentar() {
      return enviarParaPlanilha(dados).then(function (resposta) {
        var esperas = resposta && !resposta.ok && ESPERAS_POR_CODIGO[resposta.codigo];
        return esperas ? insistir(esperas, function () { return resposta; }) : resposta;
      }, function (erro) {
        return insistir(ESPERAS_FALHA, function () { throw erro; });
      });
    }

    function insistir(esperas, desistir) {
      var espera = esperas[tentativas];
      if (!espera || Date.now() - inicio + espera > TEMPO_TOTAL_TENTATIVAS) return desistir();
      tentativas += 1;
      avisarDemora();
      return new Promise(function (resolver) { setTimeout(resolver, espera); }).then(tentar);
    }

    return tentar();
  }

  function avisarDemora() {
    var texto = estado.el.tela && estado.el.tela.querySelector('[data-texto-enviando]');
    if (texto) texto.textContent = 'Está demorando mais que o normal. Continuamos tentando: não feche esta página.';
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

  /* Prévia sem a planilha ligada (api.url vazio): nada é enviado. */
  function simularEnvio() {
    return new Promise(function (resolver) {
      setTimeout(function () {
        resolver({
          ok: true,
          previa: true,
          confirmacao: 'Prévia: nada foi enviado. Com a planilha ligada, aqui aparece a mensagem de confirmação do Google Forms, com o link da comunidade.'
        });
      }, 1200);
    });
  }

  function tratarResposta(resposta) {
    if (resposta && resposta.ok) {
      if (!resposta.previa && !resposta.teste) avisarMetaDoEnvio();
      return mostrarSucesso(resposta.confirmacao);
    }
    var mensagem = (resposta && resposta.mensagem) || 'Algo deu errado no envio.';
    if (resposta && resposta.codigo === 'VALIDACAO') {
      voltarAoFormulario();
      var campos = resposta.campos || {};
      var primeiro = null;
      estado.perguntas.forEach(function (pergunta) {
        if (!campos[pergunta.id]) return;
        mostrarErro(pergunta.id, campos[pergunta.id]);
        if (!primeiro) primeiro = pergunta.id;
      });
      var aviso = h('div', { class: 'alerta alerta--erro', role: 'alert', 'data-aviso-erro': true }, [
        h('div', {}, [h('strong', { text: 'Não foi possível enviar' }), h('p', { text: mensagem })])
      ]);
      estado.el.avisos.appendChild(aviso);
      if (primeiro) focarCampo(primeiro);
      else rolarPara(area);
      return;
    }
    mostrarFalha('Não foi possível enviar por aqui', mensagem);
  }

  function mostrarFalha(titulo, mensagem) {
    var tela = mostrarTela('modelo-tela-erro-envio');
    tela.querySelector('[data-erro-titulo]').textContent = titulo;
    tela.querySelector('[data-erro-mensagem]').textContent = mensagem;
    tela.querySelector('[data-tentar-novamente]').addEventListener('click', function () {
      voltarAoFormulario();
      enviar();
    });
  }

  /*
   * Conversão "Lead PS" do pixel da Meta (assets/js/pixel-meta-formulario.js), só quando a planilha
   * confirma o envio. A Meta recebe apenas o aviso de que houve um envio, sem as respostas.
   */
  function avisarMetaDoEnvio() {
    var pixel = window.IFLPixelMeta;
    if (!pixel || typeof pixel.envioConfirmado !== 'function') return;
    try {
      pixel.envioConfirmado();
    } catch (erro) {
      /* O envio já deu certo: uma falha na medição não pode atrapalhar a confirmação. */
    }
  }

  /* Mostra a mensagem de confirmação do Google Forms; o link da comunidade vira um botão. */
  function mostrarSucesso(confirmacao) {
    estado.idEnvio = '';
    mostrarModelo('modelo-tela-sucesso', true);
    var caixa = area.querySelector('[data-confirmacao]');
    var botao = area.querySelector('[data-botao-whatsapp]');
    linhas(confirmacao || 'Sua resposta foi registrada.').forEach(function (linha) {
      if (/^https:\/\/chat\.whatsapp\.com\/\S+$/.test(linha) && botao.hidden) {
        botao.setAttribute('href', linha);
        botao.hidden = false;
        return;
      }
      caixa.appendChild(paragrafoComLinks(linha));
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
