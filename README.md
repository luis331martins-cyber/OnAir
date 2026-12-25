# OnAir

Rádios portuguesas e de todo o mundo, em direto: <https://luis331martins-cyber.github.io/OnAir/>

Favoritas, pesquisa, país e género, mostrador, e desligar sozinho.

- **Instalar:** botão **Instalar** na app. No iPhone descarrega `OnAir.mobileconfig`; no Android, `OnAir.apk`.
- **Conta** (opcional): guarda as favoritas e leva-as para todos os aparelhos. É a mesma do Norteo e usa o mesmo projeto Firebase, com um espaço só de cada conta;
  a ligação está em [`docs/firebase-config.js`](docs/firebase-config.js). Sem conta, fica tudo só no aparelho.
- **Definições** (botão em cima à direita): conta, tema, modo carro, letras grandes, tocar ao abrir, poupar dados, separador inicial, desligar sozinho e atualizar. Ficam só no aparelho.
- **Rádios:** as portuguesas estão em [`docs/portugal.js`](docs/portugal.js) (endereços da lista [M3UPT](https://github.com/LITUATUI/M3UPT)). As do mundo vêm do
  [Radio Browser](https://www.radio-browser.info), grátis e sem chave, que recebe o que pesquisas e, para as rádios dele, a que ouves.
- **Falhas:** se um endereço falhar, tenta os outros da mesma rádio e depois procura no Radio Browser; se a emissão cair, volta a ligar.
- **Com o GPS:** enquanto o GPS fala, a rádio baixa e depois sobe sozinha; numa chamada cala-se e retoma. No Android trata disso o serviço do APK;
  no iPhone é o iOS que decide, com `navigator.audioSession`.
- **Emissões `http`:** o browser e o iPhone recusam-nas. O APK toca-as e mostra mais algumas regionais.

## Publicar

GitHub Pages: **Settings → Pages → Deploy from a branch → `main`, pasta `/docs`**. O repositório tem de ser público.
Ao mudar ficheiros, sobe a versão em [`docs/sw.js`](docs/sw.js) e em `VERSAO`, em [`docs/onair.js`](docs/onair.js).

## APK

Código em [`android`](android); cria-se com `android/criar.sh saida.apk`. Precisa sempre da mesma chave (`sintonia-chave.p12`, do nome antigo da app): sem ela,
uma versão nova só instala depois de apagar a antiga. A chave nunca vai para o repositório. O que muda no site chega ao APK sem instalar outra vez.

O leitor de HLS é o [hls.js](https://github.com/video-dev/hls.js) (Apache 2.0).
