# Food Catcher

Jogo arcade de realidade aumentada e alimentação equilibrada controlado pelo corpo inteiro com `ml5.js BodyPose` (MoveNet), com alternativa de teclado.

## Executar

Na pasta do projeto, inicia um servidor local.

```sh
python -m http.server 8000
```

Abre `http://localhost:8000`. Seleciona **Jogar agora** e permite a câmara. O modelo MoveNet requer acesso à Internet para descarregar os pesos na primeira utilização. A câmara funciona em localhost ou HTTPS. Também podes selecionar **teclado** e usar as setas ou WASD (e `Espaço` / `E` para ativar o poder quando carregado).

## Funcionalidades de Realidade Aumentada

- **Corpo inteiro**: o `BodyPose` deteta o nariz (para apanhar alimentos), os ombros e as ancas (para acompanhar o tronco em movimento lateral) e os braços.
- **Barriga-balão rosa**: camada gráfica cartoon com contorno arcade desenhada diretamente sobre o tronco da pessoa, sem deformar a imagem real da câmara.
- **Extras aumentam a barriga**: cada batata frita, pizza ou donut infla o balão em +25%.
- **Alimentos variados diminuem com brilho**: apanhar alimentos saudáveis reduz a barriga (grupos novos no prato reduzem ainda mais) com partículas luminosas.
- **Prato equilibrado**: completar fruta, vegetais, proteína e cereais dá +4 pontos, reduz a barriga e lança uma celebração de estrelas.
- **Braços levantados**: quando a barra de poder está cheia, levantar ambos os braços acima dos ombros ativa a chuva dourada de alimentos e limpa os extras.
- **Explosão final**: quando o medidor da barriga chega aos 100%, o balão rebenta em confetes e estrelas antes do ecrã de fim de jogo.

Os quatro níveis avançam aos 10, 24 e 42 pontos. A velocidade e a frequência dos alimentos aumentam gradualmente. O jogo pausa automaticamente quando deixa de detetar o jogador.

## Testes

```sh
node --test game-core.test.js
```

`game-core.js` contém a lógica do jogo. `sketch.js` integra a câmara, o rastreio corporal com `ml5.js`, a barriga-balão em RA, o sistema de partículas, o áudio e a apresentação com `p5.js`. Os ficheiros `p5.js`, `p5.sound.min.js` e `ml5.js` são bibliotecas de terceiros incluídas no projeto. As ilustrações SVG originais estão em `art/`.
