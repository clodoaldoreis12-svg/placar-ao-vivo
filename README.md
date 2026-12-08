# Reis Placar

Repositório: placar-ao-vivo

Aplicativo Android de resultados esportivos em tempo real (estilo Flashscore), com duas abas:

- **Hoje** — eventos do dia separados por competição, com placar ao vivo, gols, cartões, estatísticas e classificação de cada jogo.
- **Ligas** — classificação, artilharia e assistências de cada competição (ranking no tênis e campeonato de pilotos/construtores na F1).

## Como gerar o APK

1. Envie todos estes arquivos para o repositório `placar-ao-vivo` no GitHub (branch `main`).
2. O GitHub Actions compila sozinho (aba **Actions**, leva ~5 minutos).
3. Baixe o `ReisPlacar.apk` na aba **Releases** pelo celular e instale (permita "instalar apps desconhecidos").

Cada novo envio para o `main` gera uma versão nova, que instala por cima da anterior.

## Fontes de dados

| Fonte | O que cobre | Precisa de chave? |
|---|---|---|
| ESPN | Brasileirão A e B, Copa do Brasil, Paulista, Carioca, Mineiro, Gaúcho, Libertadores, Sul-Americana, Recopa, Copa América, Argentina, Copas do Mundo (masc., fem., clubes), Intercontinental, Champions, Liga Europa, Conference, Liga das Nações, Euro, Inglaterra, Espanha, Alemanha, Itália, França, Liga Portugal, Arábia Saudita, CAN, NBA, NFL, Grand Slams, F1 | Não |
| Jolpica-F1 | Classificação e calendário da Fórmula 1 | Não |
| API-Sports (grátis, 100 consultas/dia) | Brasileirão C e D, Copa do Nordeste, Copinha, demais estaduais, Piauiense 2ª div., Liga Portugal 2, Superliga Feminina de vôlei | Sim, em Ajustes ⚙ |

A Liga Nacional de Futsal não tem fonte de dados aberta; ela aparece listada, mas sem dados.

## Estrutura

- `app/src/main/assets/www/` — interface (HTML/CSS/JS). `config.js` tem a lista de competições e os temas de cores.
- `app/src/main/java/.../MainActivity.java` — WebView + proxy nativo para as APIs.
- `.github/workflows/build-apk.yml` — compila e publica o APK.
