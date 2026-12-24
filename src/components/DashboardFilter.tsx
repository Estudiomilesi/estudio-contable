"use client";

import { useRouter } from 'next/navigation';

export default function DashboardFilter({ currentLabel }: { currentLabel: string }) {
  const router = useRouter();

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === 'ALL') {
      router.push('/');
    } else {
      router.push("/?label=" + val);
    }
  };

  return (
    <div className="flex items-center gap-2 w-full sm:w-auto">
      <label htmlFor="labelFilter" className="text-xs sm:text-sm font-semibold text-gray-700 whitespace-nowrap">Etiqueta:</label>
      <select 
        id="labelFilter"
        value={currentLabel} 
        onChange={handleChange}
        className="flex-1 sm:flex-none rounded-lg border border-gray-300 bg-white py-2 pl-3 pr-8 text-sm focus:border-indigo-500 focus:ring-indigo-500 font-medium text-gray-900 shadow-sm"
      >
        <option value="ALL">Todas las etiquetas</option>
        <option value="F">F</option>
        <option value="FJ_JF">FJ + JF</option>
        <option value="FJ">Solo FJ</option>
        <option value="JF">Solo JF</option>
      </select>
    </div>
  );
}
