import { useSearchParams } from 'react-router';

export const useUpdateSearchParams = () => {
  const [, setSearchParams] = useSearchParams();

  return (params: Record<string, string | number | boolean | null | undefined>) => {
    // React Router's search params can lag behind shallow nuqs filter updates.
    const nextSearchParams = new URLSearchParams(window.location.search);

    Object.entries(params).forEach(([key, value]) => {
      if (value === undefined || value === null) {
        nextSearchParams.delete(key);
      } else {
        nextSearchParams.set(key, String(value));
      }
    });

    setSearchParams(nextSearchParams);
  };
};
