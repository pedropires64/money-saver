import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Só em desenvolvimento: deixa abrir o `npm run dev` no iPhone pelo IP do
  // Mac na rede local. Sem isto o Next recusa a ligação de desenvolvimento
  // vinda de outro dispositivo e a página aparece mas não reage a toques.
  allowedDevOrigins: ['192.168.*.*', '10.*.*.*', '*.local'],
  // Sem o indicador "N" do Next em desenvolvimento (tapava o canto do ecrã);
  // os erros de build e de execução continuam a aparecer.
  devIndicators: false,
  turbopack: {
    // Fixa a raiz nesta pasta: sem isto, o Next pode encontrar um
    // package-lock.json numa pasta acima e usá-la como raiz — o watcher
    // do `npm run dev` deixa então de apanhar alterações (ex. globals.css).
    root: path.join(__dirname),
  },
};

export default nextConfig;
