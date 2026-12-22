# picho.gun.helper

Simulador balístico e treinador interativo para **GunBound Clássico (Thor's Hammer / World Champion)**.

## Recursos
- **16 Mobiles Clássicos** com sprites originais, status, faixa de *True Angle* e física específica para **T1, T2 e SS** (Armor, Mage, Nakmachine, Trico, Bigfoot, Boomer, Raon Launcher, Lightning, J.D, A.Sate, Ice, Turtle, Grub, Aduka, Knight e Dragon).
- **11 Mapas Originais (Lado A e Lado B)** com arte e formatos reais de terreno (Miramo Town, Meta Mine, Nirvana, Sea of Hero, Adiumroot, Dragon, Cozy Tower, Dummy Slope, Stardust, Metropolis e Cave), além de importador para mapas customizados em PNG/JPG/BMP.
- **Modo Inverso (Auto-Mira):** posicione o carrinho, ajuste o vento e clique no alvo para calcular automaticamente o tiro mais fácil, seguro e eficiente, com alternativas táticas (*Mais Seguro & Fácil*, *Tiro Alto / SS*, *Tiro Direto*).
- **Colisão opcional (`Colisão: OFF/ON`):** desligada por padrão para posicionar o carrinho e o alvo livremente em qualquer ponto do mapa (inclusive dentro de crateras/terreno destruído).
- **Responsivo para Desktop e Tablet:** suporte a toque/arraste no mapa, barra de força arrastável e botões de ajuste fino (`-1°/+1°` e `-0.05/+0.05`).

## Como rodar
```bash
npm install
npm run dev
```

Para acessar na rede local (ex: pelo tablet):
```bash
npm run dev -- --host
```
