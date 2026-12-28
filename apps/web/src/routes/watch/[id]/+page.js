import { error } from '@sveltejs/kit';
export function load({ params }) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(params.id)) error(404, 'Unknown video');
  return { id: params.id };
}
