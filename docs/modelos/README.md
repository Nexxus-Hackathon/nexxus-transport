<!--
Modelo do README do projeto. No fim do hackathon, copie este arquivo para a raiz (no lugar do README do template)
e preencha. Escreva no idioma da submissão. Quem lê é um jurado com dois minutos: o link da demo e uma imagem
vêm antes de qualquer explicação.
-->

# [PREENCHER: nome do projeto]

**[PREENCHER: o que o projeto faz, em uma frase.]**

[PREENCHER: dois ou três parágrafos curtos. Qual problema, para quem, e o que a solução faz de diferente. Diga para qual evento e desafio foi feito, com o link da submissão.]

**Demo: [PREENCHER: link público]**

![PREENCHER: descrição da imagem](docs/[PREENCHER: captura ou gif da tela principal])

## Funcionalidades

| | |
|---|---|
| ![PREENCHER](docs/[PREENCHER].jpg) | ![PREENCHER](docs/[PREENCHER].jpg) |
| **[PREENCHER: nome].** [PREENCHER: o que faz, em duas frases.] | **[PREENCHER: nome].** [PREENCHER] |

## Como rodar

Só é preciso ter Docker.

```bash
git clone https://github.com/[PREENCHER: dono]/[PREENCHER: repositório].git
cd [PREENCHER: repositório]
cp .env.example .env
docker compose up -d --build
```

Front em http://localhost:8080 · API em http://localhost:3000/api

[PREENCHER: o que precisa de chave e o que funciona sem ela.]

## Arquitetura

```
[PREENCHER: diagrama em texto. Quem fala com quem.]
```

| Parte | Tecnologia | Papel |
|---|---|---|
| `apps/web` | React, Vite, TypeScript | [PREENCHER] |
| `apps/api` | NestJS | [PREENCHER] |
| `packages/contract` | TypeScript | Formato dos dados entre front e API |

## API

| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/health` | Diz se a API está no ar e onde guarda os dados |
| [PREENCHER] | | |

## Configuração

As variáveis ficam no `.env` da raiz; o modelo comentado é o `.env.example`.

## Origem dos dados

[PREENCHER: de onde vem cada dado, de quando é e sob qual licença. O que é dado real e o que é exemplo.]

## Limitações

[PREENCHER: o que o projeto ainda não faz e o que é dado de exemplo. Curto e direto, como fato: três ou quatro linhas.]

## Uso de IA

[PREENCHER: o que foi feito com ajuda de IA (código, textos, imagens), com quais ferramentas e como foi revisado.]

## Time

| Pessoa | Papel |
|---|---|
| [PREENCHER] | [PREENCHER] |

## Créditos

[PREENCHER: dados, bibliotecas, imagens e fontes de terceiros.]

## Licença

[MIT](LICENSE)
