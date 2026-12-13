# Icônes de Gestion

Le dessin vient de l'app Mac (`~/Sites/LuminoseApp/src-tauri/icons/source.svg`), recadré sur
le carré dégradé, sans marge ni coins : iOS et Android posent leur propre masque, et un PNG
transparent deviendrait un fond noir sur l'écran d'accueil de l'iPhone.

- `plein.svg` → `public/apple-touch-icon.png` (180), `public/icone-192.png`, `public/icone-512.png`
- `masquable.svg` → `public/icone-512-masquable.png` : le dessin resserré à 82 % pour tenir
  dans la zone sûre (cercle de 80 %) des icônes « maskable ».

Rendu sur le Mac (WebKit), puis aplati sans canal alpha :

    qlmanage -t -s 1024 -o . plein.svg masquable.svg
    magick plein.svg.png -alpha remove -alpha off -resize 180x180 -strip PNG24:../public/apple-touch-icon.png
