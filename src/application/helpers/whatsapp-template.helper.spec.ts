import { WhatsappTemplatesHelper } from './whatsapp-template.helper';

describe('WhatsappTemplatesHelper', () => {
  it('incluye Yape y BCP cuando ambos están configurados', () => {
    const msg = WhatsappTemplatesHelper.getPendingPaymentMessage({
      tenantName: 'Luis',
      unitNumber: 'C-101',
      monthlyRent: 400,
      yapeNumber: '987654321',
      bcpAccount: '19112345678901',
      isAutomaticCron: true,
    });

    expect(msg).toContain('Yape al: 987654321');
    expect(msg).toContain('O vía BCP: 19112345678901');
  });

  it('omite la línea de Yape en blanco cuando el dueño aún no configuró métodos de pago', () => {
    const msg = WhatsappTemplatesHelper.getPendingPaymentMessage({
      tenantName: 'Luis',
      unitNumber: 'C-101',
      monthlyRent: 400,
      yapeNumber: '',
      bcpAccount: '',
      isAutomaticCron: false,
    });

    expect(msg).not.toContain('vía Yape al:');
    expect(msg).not.toContain('BCP');
    expect(msg).toContain('S/ 400.00');
  });

  it('muestra correctamente BCP como método principal si no hay Yape', () => {
    const msg = WhatsappTemplatesHelper.getPendingPaymentMessage({
      tenantName: 'Luis',
      unitNumber: 'C-101',
      monthlyRent: 400,
      yapeNumber: '   ',
      bcpAccount: '19112345678901',
    });

    expect(msg).not.toContain('Yape');
    expect(msg).toContain('Puedes realizar tu pago vía BCP: 19112345678901');
  });
});
