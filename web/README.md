# Nexo Play Web

O site abre diretamente na tela da Nexo Play, com código, login e senha. Após entrar, o ícone de servidor fica ao lado do botão de conta no topo. **Minha lista** fica visível no topo e reúne os títulos adicionados nos detalhes. Os catálogos de filmes e séries começam pelos últimos adicionados, inclusive na busca e nas categorias. A tela inicial mostra **Continue assistindo** quando há histórico e os últimos filmes e séries adicionados.

Minha lista e Continue assistindo são compartilhados entre servidores da mesma conta neste navegador. Cada card mostra onde foi salvo. Ao abrir um título de outro servidor, é possível procurar no servidor conectado ou mudar para o de origem. Ao continuar em outro servidor, a retomada usa o tempo salvo e, para séries, procura a mesma temporada e o mesmo episódio. Em Continue assistindo, as séries exibem a miniatura do episódio salvo ou a arte da série. A lixeira do card abre uma confirmação para apagar a posição salva.

## Testar no Ubuntu

Instale o Node.js 22 ou mais recente e o FFmpeg. Na pasta extraída, execute:

```bash
bash "Abrir Nexo Play.sh"
```

O site abre em `http://127.0.0.1:4177/`. Deixe o terminal do site aberto. Depois de atualizar os arquivos, encerre o processo anterior com Ctrl+C e rode o iniciador novamente. O duplo clique em `public/index.html` permite usar a demonstração.

## Publicar a partir do GitHub

1. Crie o repositório e envie **o conteúdo** da pasta `NexoPlay_Web`. O `Dockerfile` deve ficar na raiz do repositório.
2. Em uma hospedagem que execute aplicações Docker, conecte o repositório, selecione o `Dockerfile` da raiz e use a porta interna `4177`. O site e a API rodam juntos nesse serviço. O GitHub Pages oferece hospedagem estática e não executa a API Node.js nem o FFmpeg.
3. Configure `PUBLIC_ORIGIN` com a URL pública HTTPS atribuída pela hospedagem, como `https://nexo.exemplo.com.br`. Para `SESSION_KEY`, gere um segredo com `openssl rand -hex 32` e salve o valor nas variáveis privadas da hospedagem. Mantenha o segredo e as credenciais dos usuários fora do repositório.
4. Abra a URL pública e entre com as credenciais da Nexo Play. Teste um canal, um filme e um episódio antes de divulgar o endereço.

O endereço do JSON de códigos já vem configurado. Para usar outro diretório compatível, defina `CODES_URL` no serviço.

Se o seu provedor legado oferecer acesso somente por HTTP, `ALLOW_HTTP_UPSTREAM=true` habilita o login e o catálogo via HTTP para os endereços declarados dessa forma no JSON. `ALLOW_HTTP_MEDIA=true` permite que o servidor siga redirecionamentos HTTP no vídeo. No Ubuntu, o iniciador já permite mídia HTTP na execução local. Para exigir HTTPS também no teste local, execute `ALLOW_HTTP_MEDIA=false bash "Abrir Nexo Play.sh"`. Na hospedagem, habilite essa opção se o provedor redirecionar para HTTP. O navegador acessa o site via HTTPS, com o trecho entre a hospedagem e o provedor em HTTP quando necessário.

Capas e miniaturas são carregadas pelo site. Nos detalhes, o Cinemeta pode fornecer o fundo e o logotipo de filmes e séries, além das miniaturas de episódios. A busca roda depois de abrir os detalhes, usa o IMDb ou compara título, ano e TMDB quando disponíveis. Quando faltar uma imagem ou houver erro de carregamento, o site consulta o addon The Movie Database como segunda opção. Se o endereço principal estiver indisponível, tenta a instância do mesmo addon em tmdb.elfhosted.com. Se nenhuma imagem externa carregar, mantém a do catálogo. O player usa HLS ou reprodução direta quando o formato é compatível. Para canais MPEG-TS e vídeos em formatos como MKV, o FFmpeg prepara uma versão compatível. Nos vídeos convertidos, o avanço fica disponível à medida que os trechos são preparados. A conversão usa CPU e disco temporário do serviço.
