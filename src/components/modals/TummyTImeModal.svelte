<script lang="ts">
  import { onMount } from "svelte";
  import Modal from "./Modal.svelte";
  import TummyTimeForm from "../forms/TummyTimeForm.svelte";
  import Notification from '../Notification.svelte'

  let formRes: 'success' | 'error' | null = $state(null)
  
  let modal: Modal;

  // Coming back from Stripe without paying: reopen the form, which still has
  // their answers.
  let paymentCancelled = $state(false)
  onMount(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('tummy-time') !== 'cancelled') return
    paymentCancelled = true
    modal.openModal()
    url.searchParams.delete('tummy-time')
    window.history.replaceState(window.history.state, '', url)
  })
</script>

<button
  onclick={() => modal.openModal()}
  class="w-full md:w-fit font-semibold text-base px-6 py-3 transition-all duration-300 ease-in-out cursor-pointer rounded-md hover:scale-102 shadow-lg hover:shadow-2xl text-black bg-secondary hover:bg-[#90e8e8]"
>
  Click Here to Sign Up
</button>

<Modal
  bind:this={modal}
  title="Tummy Time Group"
  subtitle="Free, except where a price is listed"
>
  {#if paymentCancelled}
    <p class="text-sm text-amber-700 py-2">Your payment wasn't completed, so you're not signed up yet. Your answers are still here if you'd like to try again.</p>
  {/if}
  <TummyTimeForm onResult={(res) => {
    formRes = res;
    modal.closeModal();
    setTimeout(() => formRes = null, 10000);
  }} />
</Modal>


{#if formRes}
  <Notification
    message={formRes === 'success' ? 
    "Successfully submitted form. See you at Tummy Time!" : 
    'Error submitting form. Please try again another time.'}
    type={formRes}
  />
{/if}
