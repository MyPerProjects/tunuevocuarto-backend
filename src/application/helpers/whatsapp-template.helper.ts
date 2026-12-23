export class WhatsappTemplatesHelper {
  static getPendingPaymentMessage(data: {
    tenantName: string;
    unitNumber: string;
    monthlyRent: number;
    yapeNumber: string;
    bcpAccount: string;
    isAutomaticCron?: boolean;
  }): string {
    const saludo = `Hola ${data.tenantName}, te saludamos de CuarTech. 🏠`;

    const recordatorio = data.isAutomaticCron
      ? `Te recordamos que hoy vence la mensualidad de tu cuarto (${data.unitNumber}) por el monto de S/ ${Number(data.monthlyRent).toFixed(2)}.`
      : `Te recordamos que tienes un pago pendiente de tu mensualidad (${data.unitNumber}) por S/ ${Number(data.monthlyRent).toFixed(2)}.`;

    const paymentLines: string[] = [];
    const yape = data.yapeNumber?.trim();
    const bcp = data.bcpAccount?.trim();

    if (yape) {
      paymentLines.push(`📲 Puedes realizar tu pago vía Yape al: ${yape}`);
    }
    if (bcp) {
      const bcpPrefix =
        paymentLines.length > 0
          ? '💳 O vía BCP:'
          : '💳 Puedes realizar tu pago vía BCP:';
      paymentLines.push(`${bcpPrefix} ${bcp}`);
    }

    const paymentBlock =
      paymentLines.length > 0 ? `\n\n${paymentLines.join('\n')}` : '';

    return `${saludo} ${recordatorio}${paymentBlock}\n\nPor favor, envía la captura del comprobante una vez realizado. ¡Muchas gracias!`;
  }

  static getPaymentSuccessMessage(data: {
    tenantName: string;
    unitNumber: string;
    nextPaymentDate: string;
  }): string {
    return `✅ ¡Gracias por tu pago, ${data.tenantName}! Hemos registrado tu mensualidad del cuarto ${data.unitNumber}. Tu próxima fecha de pago será el ${data.nextPaymentDate}. ¡Que tengas un gran día!`;
  }
}
