import type { Metadata } from 'next';
import { Anton, Archivo, Fraunces, Instrument_Sans, Outfit, Schibsted_Grotesk } from 'next/font/google';
import './globals.css';

// Uma família por modelo (Impacto e Atelier usam duas: título e texto). Sem
// pré-carregamento: o navegador baixa só as fontes que o modelo da loja usa.
const editorial = Instrument_Sans({ variable: '--font-editorial', subsets: ['latin'], preload: false });
const impactoDisplay = Anton({ variable: '--font-impacto-display', subsets: ['latin'], weight: '400', preload: false });
const impacto = Archivo({ variable: '--font-impacto', subsets: ['latin'], preload: false });
const vitrine = Outfit({ variable: '--font-vitrine', subsets: ['latin'], preload: false });
const atelier = Fraunces({ variable: '--font-atelier', subsets: ['latin'], preload: false });
const mercado = Schibsted_Grotesk({ variable: '--font-mercado', subsets: ['latin'], preload: false });

export const metadata: Metadata = {
  title: 'Loja',
  description: 'Loja virtual feita com o Opta Commerce.',
};

// Quem já viu a intro nesta visita: marca o <html> antes da página aparecer,
// para a intro não piscar na tela (o CSS a esconde com data-intro="seen").
const INTRO_SEEN = "try{if(sessionStorage.getItem('opta-intro'))document.documentElement.dataset.intro='seen'}catch(e){}";

export default function RootLayout({ children }: LayoutProps<'/'>) {
  const fonts = [editorial, impactoDisplay, impacto, vitrine, atelier, mercado].map((f) => f.variable).join(' ');
  return (
    // O script acima muda o <html> antes do React assumir a página.
    <html lang="pt-BR" className={fonts} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: INTRO_SEEN }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
