/** Identidade da barbearia: troque aqui o nome ou as fotos. */
export const BRAND = {
  barber: 'Franklin',
  shop: '29 Barbearia',
};

/** Fotos em /public/fotos. Se faltar alguma, a tela usa um fundo neutro. */
export const PHOTOS = {
  /** Franklin de perfil, tesoura na mão */
  login: '/fotos/957d75e6-1ee6-4887-9835-9add9eaf8947.jpg',
  /** Franklin com a navalha azul, sorrindo */
  hoje: '/fotos/4135ec4d-d20e-42a0-a53f-a78473f4d4e4.jpg',
  /** recorte do rosto para o menu (mesma foto da navalha) */
  avatar: '/fotos/4135ec4d-d20e-42a0-a53f-a78473f4d4e4.jpg',
  /** topo da página pública de agendamento (barba sendo feita) */
  agendar: '/fotos/1f39926b-37a5-43f8-ad3f-a0ee37f41444.jpg',
};

/**
 * Foto de cada serviço na página de agendamento (pasta /public/fotos/servicos).
 * A chave é o nome do serviço em minúsculas e sem acento. Serviço sem foto
 * aqui simplesmente não mostra imagem.
 */
const SERVICE_PHOTOS: Record<string, string> = {
  'corte de cabelo': '/fotos/servicos/corte-de-cabelo.jpg',
  'cabelo e barba': '/fotos/servicos/cabelo-e-barba.jpg',
  'somente barba': '/fotos/servicos/somente-barba.jpg',
  'depilacao nasal e de orelha': '/fotos/servicos/depilacao-nasal.webp',
  // 'sobrancelha': '/fotos/servicos/sobrancelha.jpg',
};

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

export const serviceImage = (name: string): string | undefined => SERVICE_PHOTOS[normalize(name)];
