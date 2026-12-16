
const $ = id => document.getElementById(id);

let livros = [];
let capitulos = [];
let livroSelecionado = null;
let versaoSessao = 0;

function mensagem(texto, erro = false) {
  $("mensagem").textContent = texto;
  $("mensagem").classList.toggle("erro", erro);
}

function verificar(resposta) {
  if (resposta.error) throw resposta.error;
  return resposta.data;
}

function tratarErro(erro) {
  mensagem("Não foi possível concluir: " + erro.message, true);
}

function botao(texto, acao, classe = "") {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = texto;
  b.className = classe;
  b.onclick = acao;
  return b;
}

function texto(tag, valor, classe = "") {
  const el = document.createElement(tag);
  el.textContent = valor;
  el.className = classe;
  return el;
}

function normalizar(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

async function buscarTodos(tabela, colunas) {
  const registros = [];
  const tamanho = 500;

  for (let inicio = 0; ; inicio += tamanho) {
    const dados = verificar(
      await banco.from(tabela)
        .select(colunas)
        .order("id")
        .range(inicio, inicio + tamanho - 1)
    );

    registros.push(...dados);

    if (dados.length < tamanho) break;
  }

  return registros;
}

// AUTENTICAÇÃO

$("formLogin").onsubmit = async evento => {
  evento.preventDefault();

  const enviar = evento.submitter;
  if (enviar) enviar.disabled = true;

  try {
    mensagem("Entrando...");

    verificar(await banco.auth.signInWithPassword({
      email: $("email").value.trim(),
      password: $("senha").value
    }));

    $("senha").value = "";
  } catch (erro) {
    tratarErro(erro);
  } finally {
    if (enviar) enviar.disabled = false;
  }
};

$("sair").onclick = async () => {
  try {
    verificar(await banco.auth.signOut());
  } catch (erro) {
    tratarErro(erro);
  }
};

banco.auth.onAuthStateChange((evento, sessao) => {
  if (evento === "TOKEN_REFRESHED") return;

  const versao = ++versaoSessao;

  $("login").hidden = !!sessao;
  $("biblioteca").hidden = true;

  livros = [];
  capitulos = [];
  livroSelecionado = null;

  $("listaLivros").replaceChildren();
  $("listaCapitulos").replaceChildren();
  $("areaCapitulos").hidden = true;
  $("usuario").textContent = "";

  limparLivro();
  limparCapitulo();
  mensagem("");

  if (sessao) {
    $("usuario").textContent = sessao.user.email;

    setTimeout(async () => {
      try {
        await carregarAcervo(versao);

        if (versao === versaoSessao) {
          $("biblioteca").hidden = false;
        }
      } catch (erro) {
        if (versao === versaoSessao) {
          tratarErro(erro);
          $("login").hidden = false;
        }
      }
    }, 0);
  }
});

// CARREGAR ACERVO

async function carregarAcervo(versao = versaoSessao) {
  const dados = await Promise.all([
    buscarTodos(
      "Livros",
      "id,titulo,autor,ano,categoria,created_at"
    ),
    buscarTodos(
      "capitulos",
      "id,livro_id,numero,titulo"
    )
  ]);

  if (versao !== versaoSessao) return;

  livros = dados[0];
  capitulos = dados[1];

  const categorias = [...new Set(
    livros.map(l => l.categoria).filter(Boolean)
  )].sort((a, b) => a.localeCompare(b, "pt-BR"));

  $("totalLivros").textContent = livros.length;
  $("totalCapitulos").textContent = capitulos.length;
  $("totalCategorias").textContent = categorias.length;

  const filtroAnterior = $("filtroCategoria").value;

  $("filtroCategoria").replaceChildren(
    new Option("Todas as categorias", "")
  );

  $("categorias").replaceChildren();

  categorias.forEach(categoria => {
    $("filtroCategoria").add(
      new Option(categoria, categoria)
    );

    const opcao = document.createElement("option");
    opcao.value = categoria;
    $("categorias").append(opcao);
  });

  if (categorias.includes(filtroAnterior)) {
    $("filtroCategoria").value = filtroAnterior;
  }

  renderizarLivros();

  if (livroSelecionado !== null) {
    if (livros.some(l => l.id === livroSelecionado)) {
      renderizarCapitulos();
    } else {
      fecharCapitulos();
    }
  }

  mensagem("");
}

// CADASTRAR E EDITAR LIVROS

$("formLivro").onsubmit = async evento => {
  evento.preventDefault();

  const enviar = evento.submitter;
  if (enviar) enviar.disabled = true;

  try {
    const id = $("livroId").value;

    const dados = {
      titulo: $("titulo").value.trim(),
      autor: $("autor").value.trim(),
      ano: $("ano").value === ""
        ? null : Number($("ano").value),
      categoria: $("categoria").value.trim() || null
    };

    if (!dados.titulo || !dados.autor) {
      throw new Error("Informe título e autor.");
    }

    if (id) {
      verificar(await banco.from("Livros")
        .update(dados).eq("id", id)
        .select("id").single());
    } else {
      verificar(await banco.from("Livros")
        .insert(dados).select("id").single());
    }

    limparLivro();
    await carregarAcervo();
    mensagem("Livro salvo com sucesso!");
  } catch (erro) {
    tratarErro(erro);
  } finally {
    if (enviar) enviar.disabled = false;
  }
};

function editarLivro(livro) {
  $("livroId").value = livro.id;
  $("titulo").value = livro.titulo;
  $("autor").value = livro.autor;
  $("ano").value = livro.ano ?? "";
  $("categoria").value = livro.categoria ?? "";
  $("tituloFormulario").textContent = "Editar livro";
  $("formLivro").scrollIntoView({ behavior: "smooth" });
}

function limparLivro() {
  $("formLivro").reset();
  $("livroId").value = "";
  $("tituloFormulario").textContent = "Cadastrar livro";
}

$("cancelarLivro").onclick = limparLivro;

async function excluirLivro(livro) {
  if (!confirm(
    `Excluir "${livro.titulo}" e todos os seus capítulos?`
  )) return;

  try {
    verificar(await banco.from("Livros")
      .delete().eq("id", livro.id)
      .select("id").single());

    if (String(livro.id) === $("livroId").value) {
      limparLivro();
    }

    await carregarAcervo();
    mensagem("Livro excluído.");
  } catch (erro) {
    tratarErro(erro);
  }
}

// PESQUISA E FILTROS

function renderizarLivros() {
  const busca = normalizar($("pesquisa").value);
  const categoria = $("filtroCategoria").value;
  const ordem = $("ordenacao").value;

  const filtrados = livros.filter(livro => {
    const nomesCapitulos = capitulos
      .filter(c => c.livro_id === livro.id)
      .map(c => c.titulo).join(" ");

    const conteudo = normalizar([
      livro.titulo,
      livro.autor,
      livro.categoria,
      livro.ano,
      nomesCapitulos
    ].join(" "));

    return conteudo.includes(busca) &&
      (!categoria || livro.categoria === categoria);
  });

  filtrados.sort((a, b) => {
    if (ordem === "ano") {
      return (a.ano ?? Infinity) -
        (b.ano ?? Infinity) ||
        a.titulo.localeCompare(b.titulo, "pt-BR");
    }

    if (ordem === "recentes") {
      return b.id - a.id;
    }

    return String(a[ordem] ?? "")
      .localeCompare(String(b[ordem] ?? ""), "pt-BR");
  });

  $("resultados").textContent =
    `${filtrados.length} livro(s) encontrado(s)`;

  const lista = $("listaLivros");
  lista.replaceChildren();

  if (!filtrados.length) {
    lista.append(texto("p", "Nenhum livro encontrado."));
  }

  filtrados.forEach(livro => {
    const card = document.createElement("article");
    card.className = "livro";

    const quantidade = capitulos.filter(
      c => c.livro_id === livro.id
    ).length;

    card.append(
      texto("h3", livro.titulo),
      texto("p", "Autor: " + livro.autor),
      texto("p", "Ano: " + (livro.ano ?? "Não informado")),
      texto("span", livro.categoria || "Sem categoria", "etiqueta"),
      texto("p", quantidade + " capítulo(s)")
    );

    const acoes = document.createElement("div");
    acoes.className = "acoes";

    acoes.append(
      botao("Capítulos", () => abrirCapitulos(livro)),
      botao("Editar", () => editarLivro(livro), "secundario"),
      botao("Excluir", () => excluirLivro(livro), "excluir")
    );

    card.append(acoes);
    lista.append(card);
  });
}

$("pesquisa").oninput = renderizarLivros;
$("filtroCategoria").onchange = renderizarLivros;
$("ordenacao").onchange = renderizarLivros;

$("atualizar").onclick = async () => {
  try {
    await carregarAcervo();
    mensagem("Acervo atualizado.");
  } catch (erro) {
    tratarErro(erro);
  }
};

// GERENCIAR CAPÍTULOS

function abrirCapitulos(livro) {
  livroSelecionado = livro.id;
  limparCapitulo();
  $("areaCapitulos").hidden = false;
  renderizarCapitulos();
  $("areaCapitulos").scrollIntoView({ behavior: "smooth" });
}

function renderizarCapitulos() {
  const livro = livros.find(
    l => l.id === livroSelecionado
  );

  if (!livro) return;

  $("nomeLivro").textContent =
    "Capítulos — " + livro.titulo;

  const lista = $("listaCapitulos");
  lista.replaceChildren();

  const itens = capitulos
    .filter(c => c.livro_id === livroSelecionado)
    .sort((a, b) =>
      (a.numero ?? Infinity) -
      (b.numero ?? Infinity) || a.id - b.id
    );

  if (!itens.length) {
    lista.append(texto("p", "Nenhum capítulo cadastrado."));
  }

  itens.forEach(capitulo => {
    const card = document.createElement("div");
    card.className = "capitulo";

    const nome = capitulo.numero === null
      ? capitulo.titulo
      : capitulo.numero + ". " + capitulo.titulo;

    card.append(texto("h3", nome));

    const acoes = document.createElement("div");
    acoes.className = "acoes";

    acoes.append(
      botao("Editar", () => {
        $("capituloId").value = capitulo.id;
        $("numeroCapitulo").value = capitulo.numero ?? "";
        $("tituloCapitulo").value = capitulo.titulo;
        $("tituloCapitulo").focus();
      }, "secundario"),
      botao("Excluir", () => excluirCapitulo(capitulo), "excluir")
    );

    card.append(acoes);
    lista.append(card);
  });
}

$("formCapitulo").onsubmit = async evento => {
  evento.preventDefault();

  const enviar = evento.submitter;
  if (enviar) enviar.disabled = true;

  try {
    if (livroSelecionado === null) return;

    const id = $("capituloId").value;

    const dados = {
      livro_id: livroSelecionado,
      numero: $("numeroCapitulo").value === ""
        ? null : Number($("numeroCapitulo").value),
      titulo: $("tituloCapitulo").value.trim()
    };

    if (!dados.titulo) {
      throw new Error("Informe o título do capítulo.");
    }

    if (id) {
      verificar(await banco.from("capitulos")
        .update(dados).eq("id", id)
        .select("id").single());
    } else {
      verificar(await banco.from("capitulos")
        .insert(dados).select("id").single());
    }

    limparCapitulo();
    await carregarAcervo();
    mensagem("Capítulo salvo com sucesso!");
  } catch (erro) {
    tratarErro(erro);
  } finally {
    if (enviar) enviar.disabled = false;
  }
};

async function excluirCapitulo(capitulo) {
  if (!confirm(`Excluir "${capitulo.titulo}"?`)) return;

  try {
    verificar(await banco.from("capitulos")
      .delete().eq("id", capitulo.id)
      .select("id").single());

    limparCapitulo();
    await carregarAcervo();
    mensagem("Capítulo excluído.");
  } catch (erro) {
    tratarErro(erro);
  }
}

function limparCapitulo() {
  $("formCapitulo").reset();
  $("capituloId").value = "";
}

function fecharCapitulos() {
  livroSelecionado = null;
  $("areaCapitulos").hidden = true;
  $("listaCapitulos").replaceChildren();
  limparCapitulo();
}

$("cancelarCapitulo").onclick = limparCapitulo;
$("fecharCapitulos").onclick = fecharCapitulos;
