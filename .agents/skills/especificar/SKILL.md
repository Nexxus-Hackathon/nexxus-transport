---
name: especificar
description: Escreve a spec de uma funcionalidade no material do time antes de qualquer código e para para aprovação. Use quando pedirem para especificar, planejar ou começar uma funcionalidade nova, ou para mudar o que a tela mostra ou o contrato.
---

# Especificar

1. Ache o material do time, em `interno/` ou `../hackathons-interno` (ver "Material do time", no `AGENTS.md`), e nele a pasta do evento em andamento. Se não achar, escreva a spec na conversa, com as seções Comportamento (cenários Dado/Quando/Então), Contrato, Fora do escopo e Como conferir, e pule para o passo 6.
2. Leia o pedido. Se ele vier de um item das pendências, leia o item no `proximos-passos.md` da pasta do evento.
3. Leia `packages/contract/src/types.ts` e as specs que já existem em `specs/` da pasta do evento, para não repetir nem contradizer nenhuma.
4. Se faltar algo que muda o resultado (o que a tela mostra, de onde vem o dado, o que fica de fora), pergunte antes de escrever, em até três perguntas.
5. Crie `specs/<nome-em-kebab-case>.md` na pasta do evento, a partir de `specs/_modelo.md` da mesma pasta (se não houver, de `modelos/specs/_modelo.md` do material do time). Um comportamento por cenário, escrito como algo que se vê ou se mede. No Contrato, os tipos e as rotas exatos. Nada de detalhe de implementação que não muda o que se vê.
6. Mostre a spec e pare. Nenhum código e nenhuma mudança no contrato antes de alguém do time aprovar.
7. Aprovada a spec: commit e push dela no material do time, como manda o `AGENTS.md` de lá. Depois, o contrato neste repositório ("Dado novo, do contrato à tela", no `AGENTS.md`). Da spec, só o contrato e os testes vêm para cá.
