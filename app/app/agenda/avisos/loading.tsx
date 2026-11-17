import { Skeleton } from "@/components/ui/skeleton";

/**
 * O esqueleto desta tela, e não o da grade da Agenda (o `loading.tsx` da pasta
 * de cima desenha sete colunas de horas). Tem a forma do que chega: o cartão do
 * formulário e, ao lado, o dos últimos avisos. As medidas são as mesmas do
 * esqueleto de dentro de `AvisoDeAgendamento`, para a tela não pular duas vezes.
 */
export default function AvisosDeAgendamentoLoading() {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]" aria-busy>
      <Skeleton className="h-[30rem] w-full rounded-xl" />
      <Skeleton className="h-72 w-full rounded-xl" />
    </div>
  );
}
