package io.github.mbarneto.caravanseed;

import com.mojang.datafixers.util.Pair;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.function.Predicate;
import net.minecraft.core.Holder;
import net.minecraft.core.QuartPos;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.registries.Registries;
import net.minecraft.gametest.framework.GameTest;
import net.minecraft.gametest.framework.GameTestHelper;
import net.minecraft.util.Mth;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.LevelHeightAccessor;
import net.minecraft.world.level.StructureManager;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.Climate;
import net.minecraft.world.level.biome.MultiNoiseBiomeSourceParameterList;
import net.minecraft.world.level.biome.MultiNoiseBiomeSourceParameterLists;
import net.minecraft.world.level.chunk.ChunkGenerator;
import net.minecraft.world.level.chunk.ProtoChunk;
import net.minecraft.world.level.chunk.UpgradeData;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.dimension.DimensionType;
import net.minecraft.world.level.dimension.LevelStem;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.level.levelgen.NoiseBasedChunkGenerator;
import net.minecraft.world.level.levelgen.RandomState;
import net.minecraft.world.level.levelgen.blending.Blender;
import net.minecraft.world.level.levelgen.presets.WorldPresets;
import net.minecraft.world.level.levelgen.structure.Structure;
import net.minecraft.world.level.levelgen.structure.StructureStart;
import net.neoforged.neoforge.gametest.GameTestHolder;
import net.neoforged.neoforge.gametest.PrefixGameTestTemplate;

@GameTestHolder("caravanseed")
@PrefixGameTestTemplate(false)
public final class SurveyorGameTest {
    private static final StructureManager NO_STRUCTURES = new StructureManager(null, null, null) {
        @Override
        public List<StructureStart> startsForStructure(ChunkPos chunkPos, Predicate<Structure> structurePredicate) {
            return List.of();
        }
    };

    // The game test world is always flat, so this builds the overworld a normal (Tectonic) world gets
    // and runs its biome and noise stages on fresh chunks. Surface rules and carvers run later and can
    // change the ground, so the chunk is compared before them. Any small vanilla template will do here.
    @GameTest(templateNamespace = "minecraft", template = "bastion/mobs/empty")
    public static void surveyMatchesGeneratedChunks(GameTestHelper helper) {
        RegistryAccess registries = helper.getLevel().registryAccess();
        Overworld overworld = Overworld.of(helper);
        ChunkGenerator generator = overworld.generator();
        LevelHeightAccessor heights = overworld.heights();
        RandomState randomState = overworld.randomState();
        List<Pair<Climate.ParameterPoint, Holder<Biome>>> climates = registries
                .registryOrThrow(Registries.MULTI_NOISE_BIOME_SOURCE_PARAMETER_LIST)
                .getOrThrow(MultiNoiseBiomeSourceParameterLists.OVERWORLD)
                .parameters()
                .values();
        Surveyor surveyor = overworld.surveyor(new RegionGrid(512, 4, 64, 32, 4));

        for (int i = 0; i < 4; i++) {
            for (int j = 0; j < 4; j++) {
                ChunkPos pos = new ChunkPos(i * 125 - 250, j * 125 - 250);
                ProtoChunk chunk = new ProtoChunk(pos, UpgradeData.EMPTY, heights, registries.registryOrThrow(Registries.BIOME), null);
                generator.createBiomes(randomState, Blender.empty(), NO_STRUCTURES, chunk).join();
                generator.fillFromNoise(Blender.empty(), randomState, NO_STRUCTURES, chunk).join();
                chunk.setPersistedStatus(ChunkStatus.NOISE);

                for (int lx = 0; lx < 16; lx++) {
                    for (int lz = 0; lz < 16; lz++) {
                        int x = pos.getBlockX(lx);
                        int z = pos.getBlockZ(lz);
                        String at = "Survey at " + x + ", " + z;
                        Survey survey = surveyor.survey(x, z);
                        int ground = chunk.getHeight(Heightmap.Types.OCEAN_FLOOR_WG, lx, lz) + 1;
                        helper.assertValueEqual(survey.sighting().groundHeight(), ground, at + " ground height");
                        helper.assertTrue(
                                biomesTheChunkCouldHave(chunk, randomState, climates, x, ground, z).contains(survey.sighting().surfaceBiome()),
                                at + " surface biome " + survey.sighting().surfaceBiome().getRegisteredName());

                        // Rebuild the beneath list from the chunk, letting each Y take the biome the Survey
                        // claimed for it when the chunk could have had that one too.
                        Set<Holder<Biome>> seen = new HashSet<>(Set.of(survey.sighting().surfaceBiome()));
                        List<Survey.Beneath> rebuilt = new ArrayList<>();
                        for (int y = ground - 16; y >= heights.getMinBuildHeight(); y -= 16) {
                            Set<Holder<Biome>> allowed = biomesTheChunkCouldHave(chunk, randomState, climates, x, y, z);
                            int readY = y;
                            Optional<Survey.Beneath> claimed = survey.beneath().stream().filter(b -> b.highestY() == readY).findFirst();
                            if (claimed.isPresent() && allowed.contains(claimed.get().biome()) && seen.add(claimed.get().biome())) {
                                rebuilt.add(claimed.get());
                            } else if (Collections.disjoint(allowed, seen)) {
                                helper.fail(at + " misses the biome at Y " + y);
                            }
                        }
                        helper.assertValueEqual(survey.beneath(), rebuilt, at + " biomes beneath");
                    }
                }
            }
        }
        helper.succeed();
    }

    /** The overworld a normal (Tectonic) world gets, built from the game test world's registries and a seed, by default its own. */
    record Overworld(ChunkGenerator generator, Holder.Reference<MultiNoiseBiomeSourceParameterList> biomeTable, RandomState randomState, LevelHeightAccessor heights) {
        static Overworld of(GameTestHelper helper) {
            return of(helper, helper.getLevel().getSeed());
        }

        static Overworld of(GameTestHelper helper, long seed) {
            RegistryAccess registries = helper.getLevel().registryAccess();
            LevelStem overworld = registries.registryOrThrow(Registries.WORLD_PRESET)
                    .getOrThrow(WorldPresets.NORMAL)
                    .overworld()
                    .orElseThrow();
            ChunkGenerator generator = overworld.generator();
            DimensionType type = overworld.type().value();
            RandomState randomState = RandomState.create(
                    ((NoiseBasedChunkGenerator) generator).generatorSettings().value(),
                    registries.lookupOrThrow(Registries.NOISE),
                    seed);
            Holder.Reference<MultiNoiseBiomeSourceParameterList> biomeTable = registries
                    .registryOrThrow(Registries.MULTI_NOISE_BIOME_SOURCE_PARAMETER_LIST)
                    .getHolderOrThrow(MultiNoiseBiomeSourceParameterLists.OVERWORLD);
            return new Overworld(generator, biomeTable, randomState, LevelHeightAccessor.create(type.minY(), type.height()));
        }

        Surveyor surveyor(RegionGrid grid) {
            return new Surveyor(generator, biomeTable, randomState, heights, grid);
        }
    }

    // Minecraft breaks a tie between equally near biomes by whichever it found last on that thread,
    // so where the climate sits exactly on a boundary every tied biome is a match.
    private static Set<Holder<Biome>> biomesTheChunkCouldHave(
            ProtoChunk chunk, RandomState randomState, List<Pair<Climate.ParameterPoint, Holder<Biome>>> climates, int x, int y, int z) {
        int qx = QuartPos.fromBlock(x);
        int qy = QuartPos.fromBlock(y);
        int qz = QuartPos.fromBlock(z);
        Holder<Biome> generated = chunk.getNoiseBiome(qx, qy, qz);
        Climate.TargetPoint target = randomState.sampler().sample(qx, qy, qz);
        long nearest = climates.stream()
                .filter(c -> c.getSecond().equals(generated))
                .mapToLong(c -> fitness(c.getFirst(), target))
                .min()
                .orElseThrow();
        Set<Holder<Biome>> biomes = new HashSet<>();
        for (Pair<Climate.ParameterPoint, Holder<Biome>> c : climates) {
            if (fitness(c.getFirst(), target) == nearest) {
                biomes.add(c.getSecond());
            }
        }
        return biomes;
    }

    // Climate.ParameterPoint.fitness, which is not public.
    private static long fitness(Climate.ParameterPoint p, Climate.TargetPoint t) {
        return Mth.square(p.temperature().distance(t.temperature()))
                + Mth.square(p.humidity().distance(t.humidity()))
                + Mth.square(p.continentalness().distance(t.continentalness()))
                + Mth.square(p.erosion().distance(t.erosion()))
                + Mth.square(p.depth().distance(t.depth()))
                + Mth.square(p.weirdness().distance(t.weirdness()))
                + Mth.square(p.offset());
    }
}
