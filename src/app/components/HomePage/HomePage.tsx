"use client"
import React from 'react'
import { NavHomePage } from '@/app/components/NavHomePage/NavHomePage'
import { MainParticles } from '@/app/components/MainPartiles/MainParticles'

export const HomePage = () => {
  return (
    <div className="flex flex-col items-center justify-center w-full min-h-screen overflow-x-hidden bg-gradient-to-tl from-black via-zinc-600/20 to-black">
      <NavHomePage/>
      <MainParticles/>
    </div>
  )
}
